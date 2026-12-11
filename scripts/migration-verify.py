#!/usr/bin/env python3
"""Compare a Supabase Multitenant project with a copy of it, and say exactly what differs.

The migration verification harness (#97, spec 009 US3): given a SOURCE and a TARGET — each a panel
project (id or slug) or a Postgres DSN — it collects the facts a migration must preserve, compares
them, and prints a human pass/fail report plus JSON. Exit code 1 on any mismatch.

    python3 scripts/migration-verify.py --source mdr-source-123 --target mdr-target-123
    python3 scripts/migration-verify.py --source postgres://... --target postgres://... --json-out r.json

Read-only on both sides. The only writes belong to the operator's deliberate break test, not to
this script.

Checked: per-table row counts (public, auth, storage), sequence positions, extensions and their
versions, RLS enabled per table, policy names/commands/roles per table, function counts per schema,
grants on the public schema and its tables, end-user password hashes for a sample of auth.users,
storage buckets and object counts, sha256 of sampled objects from public buckets, and the same RLS
SELECT probes with anon and (optionally) a signed-in user on both sides.
"""
import argparse
import hashlib
import json
import os
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request

DEFAULT_PANEL = 'https://fmhych0pt0irtksig4kciewg.213.47.80.26.sslip.io'
TOKEN_FILE = '/home/z370n/.secure-upload/platform-api-token.txt'
SCHEMAS = ('public', 'auth', 'storage')

# What a backup actually carries for the platform-managed schemas (PLATFORM_DATA_TABLES in
# src/lib/backup-restore-list.ts). Everything else in auth/storage is either platform bookkeeping
# (schema_migrations, migrations) or per-session state that signing in changes (sessions,
# refresh_tokens, mfa_amr_claims): comparing those would report the verifier's own login as a
# migration mismatch.
COMPARED_COUNTS = (
    'auth.users',
    'auth.identities',
    'storage.buckets',
    'storage.objects',
)

checks: list[dict] = []


def record(name: str, source, target, detail: str = '') -> bool:
    ok = source == target
    checks.append({'check': name, 'ok': ok, 'source': source, 'target': target, 'detail': detail})
    print(f'  [{"PASS" if ok else "FAIL"}] {name}'
          + ('' if ok else f'\n         source: {source!r}\n         target: {target!r}'
             + (f'\n         {detail}' if detail else '')))
    return ok


def read_token() -> str:
    token = os.environ.get('PLATFORM_API_TOKEN')
    if token:
        return token
    try:
        with open(TOKEN_FILE) as handle:
            return [line.split(': ', 1)[1].strip() for line in handle if line.startswith('# token:')][0]
    except Exception:
        raise SystemExit(f'No token: pass --token, set $PLATFORM_API_TOKEN, or write {TOKEN_FILE}')


def call(panel, method, path, token, body=None, timeout=180):
    data = json.dumps(body).encode() if body is not None else None
    headers = {'Authorization': f'Bearer {token}'}
    if data:
        headers['Content-Type'] = 'application/json'
    request = urllib.request.Request(panel + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=ssl._create_unverified_context()) as response:
            raw = response.read()
            try:
                return response.status, json.loads(raw)
            except Exception:
                return response.status, raw
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            return error.code, json.loads(raw)
        except Exception:
            return error.code, raw
    except Exception as error:  # noqa: BLE001
        return 0, f'{type(error).__name__}: {error}'


def public_get(url, headers=None, timeout=60):
    request = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=ssl._create_unverified_context()) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()
    except Exception as error:  # noqa: BLE001
        return 0, str(error).encode()


def json_post(url, body, headers=None, timeout=60):
    request = urllib.request.Request(
        url, data=json.dumps(body).encode(), method='POST',
        headers={'Content-Type': 'application/json', **(headers or {})},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=ssl._create_unverified_context()) as response:
            raw = response.read()
            try:
                return response.status, json.loads(raw)
            except Exception:
                return response.status, raw
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            return error.code, json.loads(raw)
        except Exception:
            return error.code, raw
    except Exception as error:  # noqa: BLE001
        return 0, f'{type(error).__name__}: {error}'


class Side:
    """One side of the comparison: a panel project, or a plain Postgres DSN."""

    def __init__(self, ref: str, panel: str, token: str, label: str):
        self.label = label
        self.panel = panel
        self.token = token
        self.ref = ref
        self.dsn = ref.startswith('postgres://') or ref.startswith('postgresql://')
        self.project = None
        self.api_url = ''
        self.anon = ''
        self.service = ''

    def setup(self):
        if self.dsn:
            return
        status, projects = call(self.panel, 'GET', '/api/platform/projects', self.token)
        rows = projects if isinstance(projects, list) else (projects or {}).get('projects', [])
        if status != 200 or not isinstance(rows, list):
            raise SystemExit(f'{self.label}: cannot list projects (HTTP {status})')
        match = next((p for p in rows if self.ref in (p.get('id'), p.get('slug'))), None)
        if not match:
            raise SystemExit(f'{self.label}: no project with id or slug {self.ref!r}')
        self.project = match
        status, creds = call(self.panel, 'GET', f"/api/projects/{match['slug']}/credentials", self.token)
        if status != 200 or not isinstance(creds, dict):
            raise SystemExit(f'{self.label}: cannot read credentials (HTTP {status})')
        api = creds['api']
        self.api_url, self.anon, self.service = api['url'], api['anonKey'], api['serviceRoleKey']

    def rows(self, sql: str) -> list[list[str]]:
        if self.dsn:
            result = subprocess.run(
                ['psql', self.ref, '-tA', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-c', sql],
                capture_output=True, text=True, timeout=180,
            )
            if result.returncode != 0:
                raise RuntimeError(f'{self.label}: psql failed: {result.stderr.strip()[:300]}')
            return [line.split('|') for line in result.stdout.splitlines() if line != '']
        status, body = call(self.panel, 'POST', f"/api/projects/{self.project['slug']}/sql",
                            self.token, {'sql': sql, 'format': 'unaligned'})
        if status != 200 or not isinstance(body, dict) or not body.get('ok'):
            raise RuntimeError(f'{self.label}: SQL failed (HTTP {status}): {str(body)[:300]}')
        return [line.split('|') for line in (body.get('stdout') or '').splitlines() if line != '']

    def scalar(self, sql: str) -> str:
        rows = self.rows(sql)
        return rows[0][0] if rows and rows[0] else ''

    def storage_headers(self):
        return {'apikey': self.service, 'Authorization': f'Bearer {self.service}'}


def quote_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def in_schemas(column: str) -> str:
    return f"{column} in ({', '.join(repr(s) for s in SCHEMAS)})"


def table_list(side: Side) -> list[tuple[str, str]]:
    rows = side.rows(
        "select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
        f"where c.relkind = 'r' and {in_schemas('n.nspname')} order by 1, 2"
    )
    return [(row[0], row[1]) for row in rows if len(row) >= 2]


def collect(side: Side, sample: int) -> dict:
    facts: dict = {'tables': [], 'counts': {}, 'sequences': {}, 'extensions': {},
                   'rls': {}, 'policies': {}, 'functions': {}, 'public_schema_grants': [],
                   'public_table_grants': [], 'auth': {}, 'storage': {}}

    tables = table_list(side)
    facts['tables'] = [f'{schema}.{table}' for schema, table in tables]

    if tables:
        unions = ' union all '.join(
            f"select {schema + '.' + table!r} as name, count(*)::text from "
            f'{quote_ident(schema)}.{quote_ident(table)}'
            for schema, table in tables
        )
        facts['counts'] = {row[0]: int(row[1]) for row in side.rows(unions) if len(row) >= 2}

    facts['sequences'] = {
        f'{row[0]}.{row[1]}': row[2]
        for row in side.rows(
            "select schemaname, sequencename, coalesce(last_value::text, 'null') from pg_sequences "
            f"where {in_schemas('schemaname')} order by 1, 2"
        ) if len(row) >= 3
    }

    facts['extensions'] = {
        row[0]: row[1] for row in side.rows('select extname, extversion from pg_extension order by 1')
        if len(row) >= 2
    }

    for row in side.rows(
        "select n.nspname, c.relname, c.relrowsecurity::text from pg_class c "
        "join pg_namespace n on n.oid = c.relnamespace "
        f"where c.relkind = 'r' and {in_schemas('n.nspname')} order by 1, 2"
    ):
        if len(row) >= 3:
            facts['rls'][f'{row[0]}.{row[1]}'] = row[2]

    for row in side.rows(
        "select schemaname, tablename, policyname, cmd, coalesce(array_to_string(roles, ','), '') "
        f"from pg_policies where {in_schemas('schemaname')} order by 1, 2, 3"
    ):
        if len(row) >= 5:
            facts['policies'][f'{row[0]}.{row[1]}.{row[2]}'] = f'{row[3]}|{row[4]}'

    for row in side.rows(
        "select n.nspname, count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
        f"where p.prokind = 'f' and {in_schemas('n.nspname')} group by 1 order by 1"
    ):
        if len(row) >= 2:
            facts['functions'][row[0]] = int(row[1])

    # information_schema has no schema_privileges view in Postgres; read the ACL directly.
    facts['public_schema_grants'] = sorted(
        tuple(row[:2]) for row in side.rows(
            "select case when acl.grantee = 0 then 'PUBLIC' else pg_get_userbyid(acl.grantee) end, "
            "acl.privilege_type from pg_namespace n, aclexplode(n.nspacl) acl "
            "where n.nspname = 'public' order by 1, 2"
        ) if len(row) >= 2
    )
    facts['public_table_grants'] = sorted(
        tuple(row[:3]) for row in side.rows(
            "select table_name, grantee, privilege_type from information_schema.role_table_grants "
            "where table_schema = 'public' order by 1, 2, 3"
        ) if len(row) >= 3
    )

    facts['auth']['user_count'] = int(side.scalar('select count(*) from auth.users') or 0)
    facts['auth']['sample'] = [
        {'id': row[0], 'password_md5': row[1]}
        for row in side.rows(
            'select id::text, coalesce(md5(encrypted_password), \'\') from auth.users '
            f'order by id limit {int(sample)}'
        ) if len(row) >= 2
    ]

    buckets = side.rows('select id, public::text from storage.buckets order by 1')
    facts['storage']['buckets'] = [f'{row[0]}|{row[1]}' for row in buckets if len(row) >= 2]
    facts['storage']['object_counts'] = {
        row[0]: int(row[1]) for row in side.rows(
            'select bucket_id, count(*)::text from storage.objects group by 1 order by 1'
        ) if len(row) >= 2
    }
    samples: dict[str, list[str]] = {}
    for row in buckets:
        bucket, public = row[0], row[1] == 'true'
        if not public:
            continue
        samples[bucket] = [
            r[0] for r in side.rows(
                f'select name from storage.objects where bucket_id = {bucket!r} order by name limit {int(sample)}'
            ) if r
        ]
    facts['storage']['public_samples'] = samples
    return facts


def compare_facts(source: Side, target: Side, facts_a: dict, facts_b: dict, sample: int):
    record('tables in public/auth/storage', facts_a['tables'], facts_b['tables'])
    def compared_counts(counts: dict) -> dict:
        selected = {name: count for name, count in counts.items()
                    if name.startswith('public.') or name in COMPARED_COUNTS}
        return selected

    counts_a, counts_b = compared_counts(facts_a['counts']), compared_counts(facts_b['counts'])
    if counts_a == counts_b:
        record('per-table row counts (public, auth users/identities, storage buckets/objects)',
               counts_a, counts_b)
    else:
        # Name each table that differs, so a failed run says exactly what to look at.
        for table in sorted(set(counts_a) | set(counts_b)):
            if counts_a.get(table) != counts_b.get(table):
                record(f'row count {table}', counts_a.get(table), counts_b.get(table),
                       'this table differs between source and target')
    def public_sequences(sequences: dict) -> dict:
        # auth sequences move when a session is created; only the application's own sequences
        # describe migrated data.
        return {name: value for name, value in sequences.items() if name.startswith('public.')}

    record('sequence positions (public schema)',
           public_sequences(facts_a['sequences']), public_sequences(facts_b['sequences']))
    record('extensions (name and version)', facts_a['extensions'], facts_b['extensions'])
    record('row level security enabled per table', facts_a['rls'], facts_b['rls'])
    record('policy names, commands and roles per table', facts_a['policies'], facts_b['policies'])
    record('function count per schema', facts_a['functions'], facts_b['functions'])
    record('grants on the public schema', facts_a['public_schema_grants'], facts_b['public_schema_grants'])
    record('grants on public tables', facts_a['public_table_grants'], facts_b['public_table_grants'])

    record('auth.users count', facts_a['auth']['user_count'], facts_b['auth']['user_count'])
    sample_ids_a = {u['id'] for u in facts_a['auth']['sample']}
    sample_ids_b = {u['id'] for u in facts_b['auth']['sample']}
    record(f'bcrypt password hashes for {sample} sampled users',
           sorted((u['id'], u['password_md5']) for u in facts_a['auth']['sample']),
           sorted((u['id'], u['password_md5']) for u in facts_b['auth']['sample']),
           f'sampled ids source={len(sample_ids_a)} target={len(sample_ids_b)}')

    record('storage buckets (id and public flag)', facts_a['storage']['buckets'], facts_b['storage']['buckets'])
    record('storage object count per bucket',
           facts_a['storage']['object_counts'], facts_b['storage']['object_counts'])

    for bucket, names in facts_a['storage']['public_samples'].items():
        target_names = facts_b['storage']['public_samples'].get(bucket, [])
        record(f'public bucket {bucket}: sampled object names', names, target_names)
        for name in names:
            if target.project is None or source.project is None:
                continue
            _s, body_a = public_get(f"{source.api_url}/storage/v1/object/public/{bucket}/{name}")
            _t, body_b = public_get(f"{target.api_url}/storage/v1/object/public/{bucket}/{name}")
            record(f'object bytes {bucket}/{name}',
                   hashlib.sha256(body_a).hexdigest(), hashlib.sha256(body_b).hexdigest())


def rls_probes(source: Side, target: Side, facts_a: dict, probe_login):
    tables = [name for name, enabled in facts_a['rls'].items() if enabled == 'true'][:3]
    if not tables:
        record('RLS probes', 'no RLS table to probe', 'no RLS table to probe')
        return

    tokens = {'anon': (source.anon, target.anon)}
    if probe_login:
        email, password = probe_login
        access = {}
        for side, key in ((source, 'source'), (target, 'target')):
            status, body = json_post(
                f'{side.api_url}/auth/v1/token?grant_type=password', {'email': email, 'password': password},
                headers={'apikey': side.anon},
            )
            access[key] = body.get('access_token') if isinstance(body, dict) else None
        record('the same end user can sign in on both sides',
               bool(access['source']), bool(access['target']))
        if access['source'] and access['target']:
            tokens['authenticated'] = (access['source'], access['target'])

    for name in tables:
        schema, table = name.split('.', 1)
        if schema != 'public':
            continue  # PostgREST exposes public; auth/storage RLS is compared structurally above
        for role, (token_a, token_b) in tokens.items():
            def probe(side, token):
                status, body = public_get(
                    f"{side.api_url}/rest/v1/{table}?select=*",
                    headers={'apikey': side.anon, 'Authorization': f'Bearer {token}'},
                )
                if isinstance(body, bytes):
                    try:
                        parsed = json.loads(body)
                        length = len(parsed) if isinstance(parsed, list) else 1
                    except Exception:
                        length = 0
                else:
                    length = 0
                return f'{status}:{length}'
            record(f'RLS probe {name} as {role}', probe(source, token_a), probe(target, token_b))


def main() -> int:
    parser = argparse.ArgumentParser(description='Verify a project copy against its source (#97).')
    parser.add_argument('--source', required=True, help='project id/slug, or postgres:// DSN')
    parser.add_argument('--target', required=True, help='project id/slug, or postgres:// DSN')
    parser.add_argument('--panel', default=DEFAULT_PANEL)
    parser.add_argument('--token', default=None)
    parser.add_argument('--sample', type=int, default=20, help='users/objects to sample (default 20)')
    parser.add_argument('--probe-login', default=None, metavar='EMAIL:PASSWORD',
                        help='also sign this end user in on both sides')
    parser.add_argument('--json-out', default=None)
    args = parser.parse_args()

    token = args.token or read_token()
    probe_login = tuple(args.probe_login.split(':', 1)) if args.probe_login else None

    source = Side(args.source, args.panel, token, 'source')
    target = Side(args.target, args.panel, token, 'target')
    print(f'=== migration verify: {args.source} -> {args.target} ===\n')
    try:
        source.setup()
        target.setup()
        facts_a = collect(source, args.sample)
        facts_b = collect(target, args.sample)
        compare_facts(source, target, facts_a, facts_b, args.sample)
        rls_probes(source, target, facts_a, probe_login)
    except Exception as error:  # noqa: BLE001
        record('run completed without an unexpected exception', 'ok', f'{type(error).__name__}: {error}')

    mismatches = [check['check'] for check in checks if not check['ok']]
    report = {
        'ok': not mismatches,
        'source': args.source,
        'target': args.target,
        'generated': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'checks': checks,
        'mismatches': mismatches,
    }
    print(f'\n=== {len(checks) - len(mismatches)}/{len(checks)} checks passed ===')
    if mismatches:
        print('MISMATCHES:')
        for name in mismatches:
            print(f'  - {name}')
    print('\n' + json.dumps(report, indent=2))
    if args.json_out:
        with open(args.json_out, 'w') as handle:
            json.dump(report, handle, indent=2)
        print(f'\n(wrote {args.json_out})')
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
