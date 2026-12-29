#!/usr/bin/env python3
"""Move an application from one Supabase database and storage to another, and back.

    move.py preflight <config>   what is there, and what will not move by itself
    move.py freeze <config>      stop writes on the source (reads keep working)
    move.py copy <config>        schema, users, sessions, rows, files; replaces the target's content
                                 (a frozen target stays frozen: the way back)
    move.py verify <config>      row counts and checksums per table, checksums per file
    move.py unfreeze <config>    allow writes on the source again
    add --reverse to any of them to swap the sides (the way back)

The config is a JSON file with secrets (keep it mode 0600):
    {"source": {"db": {...}, "api_url": "https://…", "service_key": "…"}, "target": {…}}
    "rewrite_urls": true at the top level changes stored file addresses from one side's to the other's.
    db is {"container": "<name>"} for a database on this host, or
    {"host":…,"port":…,"user":…,"password":…,"dbname":…,"sslmode":"require"}
Nothing is written to disk; passwords are passed in the environment, not on command lines.
"""
import hashlib, json, os, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

PG_IMAGE = os.environ.get('MOVE_PG_IMAGE', 'supabase/postgres:17.6.1.136')
MANAGED = ('auth', 'storage', 'realtime', '_realtime', 'extensions', 'graphql', 'graphql_public', 'vault', 'net',
           'supabase_functions', 'pgbouncer', 'pgsodium', 'pgsodium_masks', 'cron', '_analytics', '_supavisor', 'smbt_move')
NEVER_COPY = {'auth.schema_migrations', 'auth.custom_oauth_providers', 'auth.instances'}
STORAGE_TABLES = ['storage.buckets', 'storage.objects']
FREEZE = 'zz_move_freeze'


def fail(message):
    sys.exit(f'STOPPED: {message}')


def log(message):
    print(f'{time.strftime("%H:%M:%S")} {message}', flush=True)


class Side:
    def __init__(self, name, config):
        self.name, self.api, self.key = name, config['api_url'].rstrip('/'), config['service_key']
        self.db = config['db']

    def command(self, program, *args):
        db = self.db
        if 'container' in db:
            inner = f'exec {program} -U supabase_admin -d "$PGDATABASE" "$@"'
            return ['docker', 'exec', '-i', db['container'], 'sh', '-c', inner, 'sh', *args], None
        env = {**os.environ, 'PGHOST': db['host'], 'PGPORT': str(db['port']), 'PGUSER': db['user'],
               'PGPASSWORD': db['password'], 'PGDATABASE': db['dbname'], 'PGSSLMODE': db.get('sslmode', 'require')}
        names = ['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE']
        flags = [f for n in names for f in ('-e', n)]
        return ['docker', 'run', '--rm', '-i', '--network', 'host', *flags, '--entrypoint', program, PG_IMAGE, *args], env

    def run(self, program, args, data=None):
        command, env = self.command(program, *args)
        result = subprocess.run(command, input=data, capture_output=True, env=env)
        if result.returncode:
            fail(f'{self.name}: {program} failed: {result.stderr.decode(errors="replace").strip()[-600:]}')
        return result.stdout

    def sql(self, statement):
        """Run a script; all of it or none of it."""
        return self.run('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-'],
                        ("set timezone='UTC';\n" + statement).encode())

    def rows(self, query, qualified=False):
        """`qualified` empties the search path, so that printed definitions name every schema."""
        setup = "set search_path = '';\n" if qualified else ''
        out = self.sql(f'{setup}select coalesce(jsonb_agg(q), \'[]\') from ({query}) q;')
        return json.loads(out.decode().strip().splitlines()[-1])


def quote(name):
    return '"' + name.replace('"', '""') + '"'


def literal(value):
    return 'null' if value is None else "'" + str(value).replace("'", "''") + "'"


def table_name(qualified):
    schema, table = qualified.split('.', 1)
    return f'{quote(schema)}.{quote(table)}'


def managed_list():
    return ', '.join(literal(s) for s in MANAGED)


def user_schemas(side):
    return [r['n'] for r in side.rows(
        f"select nspname n from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' "
        f"and nspname not in ({managed_list()}) order by 1")]


def columns(side, schemas):
    """schema.table -> columns that can be written."""
    found = {}
    for r in side.rows(
            "select n.nspname||'.'||c.relname t, a.attname col from pg_class c join pg_namespace n on n.oid=c.relnamespace "
            "join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and a.attgenerated='' "
            f"where c.relkind in ('r','p') and not c.relispartition and n.nspname in ({', '.join(map(literal, schemas))}) "
            "order by 1, a.attnum"):
        found.setdefault(r['t'], []).append(r['col'])
    return found


def privileges(side, what):
    """Tables the connecting role may use in the given way, e.g. 'select'."""
    checks = ' and '.join(f"has_table_privilege(c.oid, {literal(p)})" for p in what)
    return {r['t'] for r in side.rows("select n.nspname||'.'||c.relname t from pg_class c join pg_namespace n "
                                      f"on n.oid=c.relnamespace where c.relkind in ('r','p') and {checks}")}


def select_list(source, table, cols, rewrite):
    """The columns to read from a table, with file addresses of the source turned into the target's."""
    if not rewrite or table.startswith('storage.'):
        return ', '.join(map(quote, cols))
    old, new = map(literal, rewrite)
    types = {r['a']: r['t'] for r in source.rows(
        "select attname a, format_type(atttypid, atttypmod) t from pg_attribute where attnum > 0 and not attisdropped "
        f"and attrelid = {literal(table_name(table))}::regclass and format_type(atttypid, atttypmod) ~ '^(text|character|jsonb?)'")}
    return ', '.join(
        f'case when strpos({quote(c)}::text, {old}) > 0 then replace({quote(c)}::text, {old}, {new})::{types[c]} '
        f'else {quote(c)} end as {quote(c)}' if c in types else quote(c) for c in cols)


def data_tables(source, target):
    """What to copy: every user table, the sign-in tables and the storage catalogue, with common columns."""
    schemas = user_schemas(source) + ['auth', 'storage']
    a, b = columns(source, schemas), columns(target, schemas)
    readable, writable = privileges(source, ['select']), privileges(target, ['insert', 'delete'])
    chosen, problems = {}, []
    for table, cols in a.items():
        schema = table.split('.')[0]
        if table in NEVER_COPY or (schema == 'storage' and table not in STORAGE_TABLES):
            continue
        if table not in readable:
            problems.append(f'{table} cannot be read on the {source.name}') if schema not in ('auth', 'storage') else None
            continue
        if table in b and table not in writable:
            if source.rows(f'select 1 from {table_name(table)} limit 1'):
                problems.append(f'{table} has rows and cannot be written on the {target.name}')
            continue
        if table not in b:
            if source.rows(f'select 1 from {table_name(table)} limit 1'):
                problems.append(f'{table} has rows and does not exist on the {target.name}')
            continue
        common = [c for c in cols if c in b[table]]
        for extra in (c for c in cols if c not in b[table]):
            if source.rows(f'select 1 from {table_name(table)} where {quote(extra)} is not null limit 1'):
                problems.append(f'{table}.{extra} has values and does not exist on the {target.name}')
        chosen[table] = common
    return chosen, problems


def outgoing(source, extensions):
    """What runs or calls out by itself, by name only: commands and trigger definitions carry keys."""
    found = {}
    if 'pg_cron' in extensions:
        found['SCHEDULED JOBS to recreate by hand'] = source.rows(
            "select coalesce(jobname, 'job ' || jobid) || ' (' || schedule || case when active then ')' else ', off)' end n "
            'from cron.job order by 1')
    found['WEBHOOKS: copied with their tables, still calling the old addresses; check each one'] = source.rows(
        "select t.tgname || ' on ' || t.tgrelid::regclass::text n from pg_trigger t join pg_proc p on p.oid = t.tgfoid "
        "where not t.tgisinternal and p.proname = 'http_request' "
        "and p.pronamespace::regnamespace::text = 'supabase_functions' order by 1", qualified=True)
    found['functions that make HTTP calls; check their addresses'] = source.rows(
        "select p.oid::regprocedure::text n from pg_proc p where p.prosrc ~* '\\mnet\\.http_' "
        f'and p.pronamespace::regnamespace::text not in ({managed_list()}) order by 1', qualified=True)
    return {label: [r['n'] for r in rows] for label, rows in found.items()}


def preflight(source, target):
    info = {}
    for side in (source, target):
        info[side.name] = side.rows(
            "select current_setting('server_version') version, pg_size_pretty(pg_database_size(current_database())) size, "
            "current_setting('max_connections') max_connections")[0]
        log(f'{side.name}: {info[side.name]}')
    if info[source.name]['version'].split('.')[0] != info[target.name]['version'].split('.')[0]:
        fail('the two databases are on different major versions')
    wanted = {r['extname'] for r in source.rows('select extname from pg_extension')}
    available = {r['name'] for r in target.rows('select name from pg_available_extensions')}
    if wanted - available:
        fail(f'the {target.name} lacks extensions: {sorted(wanted - available)}')
    tables, problems = data_tables(source, target)
    log(f'schemas {user_schemas(source)}, {len(tables)} tables to copy, extensions {sorted(wanted)}')
    for problem in problems:
        log(f'PROBLEM: {problem}')
    checks = {
        'custom sign-in providers (recreate them by hand; their secrets cannot be read)':
            "select count(*) n from information_schema.tables where table_schema='auth' and table_name='custom_oauth_providers'",
        'sign-in users': 'select count(*) n from auth.users',
        'stored files': 'select count(*) n from storage.objects',
        'tables published to realtime': "select count(*) n from pg_publication_tables where pubname='supabase_realtime'",
    }
    for label, query in checks.items():
        n = source.rows(query)[0]['n']
        if label.startswith('custom') and n:
            n = source.rows('select count(*) n from auth.custom_oauth_providers')[0]['n']
        log(f'{label}: {n}')
    if 'supabase_vault' in wanted:
        log(f"vault secrets: {source.rows('select count(*) n from vault.secrets')[0]['n']}")
    for label, names in outgoing(source, wanted).items():
        log(f'{label}: {len(names)}')
        for name in names:
            log(f'    {name}')
    if problems:
        fail('see the problems above')


def refuse_function(files_open=False):
    """The trigger function behind the freeze. `files_open` lets the move itself upload files."""
    skip = "if tg_table_schema = 'storage' then return null; end if; " if files_open else ''
    return (f"create or replace function smbt_move.refuse() returns trigger language plpgsql as $f$ begin {skip}"
            "raise exception 'writes are paused while this application is being moved' using errcode = '25006'; end $f$;")


def frozen(side):
    return bool(side.rows("select 1 n from pg_namespace where nspname = 'smbt_move'"))


# Without these paused, a sign-in or an upload could still change the old side after the last copy.
MUST_FREEZE = {'auth.users', 'auth.identities', 'auth.sessions', 'auth.refresh_tokens', 'auth.mfa_factors',
               'auth.one_time_tokens', 'storage.objects', 'storage.buckets'}


def freeze(source):
    tables = [t for t in columns(source, user_schemas(source) + ['auth', 'storage'])
              if not t.startswith('storage.') or t in STORAGE_TABLES]
    source.sql('create schema if not exists smbt_move;\n' + refuse_function() +
               '\ngrant usage on schema smbt_move to public; grant execute on function smbt_move.refuse() to public;')
    refused = []
    for table in tables:
        statement = (f'create or replace trigger {FREEZE} before insert or update or delete or truncate on '
                     f'{table_name(table)} for each statement execute function smbt_move.refuse();')
        command, env = source.command('psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c', statement)
        if subprocess.run(command, capture_output=True, env=env).returncode:
            refused.append(table)
    log(f'writes paused on {len(tables) - len(refused)} tables of the {source.name}')
    if refused:
        log(f'NOT paused (no permission): {refused}')
    needed = [t for t in refused if t in MUST_FREEZE or t.split('.')[0] not in ('auth', 'storage')]
    if needed:
        fail(f'writes could not be paused on {needed}')


def unfreeze(source):
    # Dropping a trigger needs ownership of its table, which hosted `postgres` lacks on the sign-in
    # tables. Dropping the function it calls takes the triggers with it and needs no such thing.
    source.sql('drop schema if exists smbt_move cascade;')
    log(f'writes allowed again on the {source.name}')


# `public` is emptied, not dropped: a hosted project's `postgres` cannot always drop it.
EMPTY_PUBLIC = """do $move$
declare statements text[]; s text;
begin
  -- All names are worked out before the first drop: a cascade removes things still on the list.
  select coalesce(array_agg(statement), '{}') into statements from (
    select format('drop %s if exists %s cascade', case c.relkind when 'v' then 'view' when 'm' then 'materialized view'
             when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end, c.oid::regclass) as statement
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
    union all
    select format('drop routine if exists %s cascade', p.oid::regprocedure)
      from pg_proc p where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype in ('e', 'i'))
    union all
    select format('drop type if exists %s cascade', t.oid::regtype)
      from pg_type t left join pg_class c on c.oid = t.typrelid
     where t.typnamespace = 'public'::regnamespace and (t.typtype in ('e', 'd', 'r') or c.relkind = 'c')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = t.oid and d.deptype = 'e')
  ) listed;
  foreach s in array statements loop
    execute s;
  end loop;
end $move$;"""


def clear_default_grants(target):
    """Default grants would give the new objects access the application may have taken away.

    Those of the connecting role are removed here; the dump puts the source's own back at the end.
    """
    rows = target.rows(
        "select distinct n.nspname s, d.defaclobjtype k, case when a.grantee = 0 then 'public' else quote_ident(r.rolname) end g "
        "from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace, lateral aclexplode(d.defaclacl) a "
        "left join pg_roles r on r.oid = a.grantee where d.defaclrole = current_user::regrole "
        f"and n.nspname not in ({managed_list()})")
    kinds = {'r': 'tables', 'S': 'sequences', 'f': 'functions', 'T': 'types'}
    return [f"alter default privileges in schema {quote(r['s'])} revoke all on {kinds[r['k']]} from {r['g']};" for r in rows]


def copy_schema(source, target):
    schemas = user_schemas(source)
    args = ['--schema-only', '--quote-all-identifiers'] + [f'--schema={s}' for s in schemas]
    dump = source.run('pg_dump', args).decode()
    me = target.rows('select current_user u, rolsuper s from pg_roles where rolname = current_user')[0]

    def wanted(line):
        if 'smbt_move' in line or line.startswith(('\\', 'COMMENT ON SCHEMA "public"')):
            return False
        # Another role's defaults can only be set by a superuser; a project already has its own.
        other = line.startswith('ALTER DEFAULT PRIVILEGES FOR ROLE') and f'FOR ROLE "{me["u"]}"' not in line
        return me['s'] or not other

    keep = [line for line in dump.splitlines() if wanted(line)]
    script = '\n'.join(keep).replace('CREATE SCHEMA "public";', 'CREATE SCHEMA IF NOT EXISTS "public";')
    extensions = source.rows('select e.extname n, x.nspname s from pg_extension e join pg_namespace x on x.oid=e.extnamespace')
    prepare = [f'create schema if not exists {quote(e["s"])}; create extension if not exists {quote(e["n"])} with schema {quote(e["s"])};'
               for e in extensions if e['n'] not in ('plpgsql',)]
    drop = [f'drop schema if exists {quote(s)} cascade;' for s in user_schemas(target) if s != 'public']
    drop += [EMPTY_PUBLIC] + clear_default_grants(target)
    # Triggers and policies the application put on the sign-in and storage tables.
    ours = f"p.pronamespace::regnamespace::text not in ({managed_list()})"
    triggers = source.rows(
        "select g.tgname n, c.oid::regclass::text t, pg_get_triggerdef(g.oid) d from pg_trigger g "
        "join pg_class c on c.oid=g.tgrelid join pg_proc p on p.oid=g.tgfoid "
        f"where c.relnamespace::regnamespace::text in ('auth','storage') and not g.tgisinternal and {ours} "
        f"and g.tgname <> {literal(FREEZE)}", qualified=True)
    policies = source.rows(
        "select policyname n, schemaname sch, tablename t, permissive, cmd, "
        "roles::text[] r, qual, with_check from pg_policies where schemaname in ('auth','storage')", qualified=True)
    after = [f'drop trigger if exists {quote(g["n"])} on {g["t"]}; {g["d"]};' for g in triggers]
    for p in policies:
        on = f'{quote(p["sch"])}.{quote(p["t"])}'
        roles = ', '.join('public' if r == 'public' else quote(r) for r in p['r'])
        after.append(f'drop policy if exists {quote(p["n"])} on {on}; create policy {quote(p["n"])} on {on} '
                     f'as {p["permissive"]} for {p["cmd"]} to {roles}'
                     + (f' using ({p["qual"]})' if p['qual'] else '')
                     + (f' with check ({p["with_check"]})' if p['with_check'] else '') + ';')
    published = source.rows("select schemaname s, tablename t from pg_publication_tables where pubname='supabase_realtime'")
    after += [f'alter publication supabase_realtime add table {quote(r["s"])}.{quote(r["t"])};' for r in published]
    target.sql('\n'.join(drop + prepare + [script] + after))
    log(f'schema: {len(schemas)} schemas, {len(triggers)} triggers and {len(policies)} policies on sign-in/storage, '
        f'{len(published)} published tables')


def copy_data(source, target, rewrite):
    tables, problems = data_tables(source, target)
    if problems:
        fail('; '.join(problems))
    script = ["set session_replication_role = replica;"]
    script += [f'delete from {table_name(t)};' for t in tables]
    body = '\n'.join(script).encode() + b'\n'
    total = 0
    for table, cols in tables.items():
        listed = ', '.join(map(quote, cols))
        chosen = select_list(source, table, cols, rewrite)
        data = source.run('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c',
                                   f"set timezone='UTC'; copy (select {chosen} from {table_name(table)}) to stdout"])
        total += data.count(b'\n')
        body += f'copy {table_name(table)} ({listed}) from stdin;\n'.encode() + data + b'\\.\n'
    for s in source.rows("select schemaname||'.'||sequencename n, last_value v from pg_sequences "
                         f"where schemaname in ({', '.join(map(literal, user_schemas(source) + ['auth']))}) and last_value is not null"):
        body += f"select setval({literal(table_name(s['n']))}, {int(s['v'])}, true);\n".encode()
    target.run('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-'], body)
    log(f'rows: {total} in {len(tables)} tables ({len(body) // 1024 // 1024} MB)')


def vault_secrets(side):
    if not side.rows("select 1 n from pg_extension where extname='supabase_vault'"):
        return []
    return side.rows('select id, name, description d, decrypted_secret v from vault.decrypted_secrets order by created_at')


def copy_vault(source, target):
    secrets = vault_secrets(source)
    if not secrets:
        return
    there = vault_secrets(target)
    # A secret's id is part of its encryption, so keeping the id means encrypting again for it.
    # That takes rights a hosted project's `postgres` does not have.
    keep_ids = target.rows(
        "select has_table_privilege('vault.secrets', 'update') and coalesce(bool_and(has_function_privilege(oid, 'execute')), "
        "false) ok from pg_proc where pronamespace = 'vault'::regnamespace and proname = '_crypto_aead_det_encrypt'")[0]['ok']
    renamed = 0
    for s in secrets:
        match = next((t for t in there if t['id'] == s['id'] or (s['name'] and t['name'] == s['name'])), None)
        value, name, description = literal(s['v']), literal(s['name']), literal(s['d'] or '')
        if match:
            if match['v'] != s['v']:
                target.sql(f"select vault.update_secret({literal(match['id'])}, {value}, {name}, {description});")
            continue
        create = f"select vault.create_secret({value}, {name}, {description})"
        if keep_ids:
            target.sql(
                f"create temporary table moved on commit drop as {create} as id;\n"
                f"update vault.secrets set id = {literal(s['id'])}, secret = encode(vault._crypto_aead_det_encrypt("
                f"message := convert_to({value}, 'utf8'), additional := convert_to({literal(s['id'])}, 'utf8'), "
                f"key_id := 0, context := 'pgsodium'::bytea, nonce := nonce), 'base64') where id = (select id from moved);")
        else:
            target.sql(create + ';')
            renamed += 1
    log(f'vault: {len(secrets)} secrets, encrypted with the {target.name}\'s own key')
    if renamed:
        log(f'PROBLEM: {renamed} secrets got a new id on the {target.name}; rows that refer to them by id need updating')


def objects(side):
    return side.rows('select bucket_id b, name n, owner::text o, owner_id oi, created_at::text c, updated_at::text u, '
                     "metadata->>'mimetype' m, metadata->>'cacheControl' cc from storage.objects order by 1, 2")


def file_request(side, bucket, name, data=None, headers=None):
    url = f'{side.api}/storage/v1/object/{urllib.parse.quote(bucket)}/{urllib.parse.quote(name)}'
    request = urllib.request.Request(url, data=data, method='POST' if data is not None else 'GET', headers={
        'apikey': side.key, 'Authorization': f'Bearer {side.key}', **(headers or {})})
    for attempt in (1, 2, 3):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return response.read()
        except (urllib.error.URLError, TimeoutError) as error:
            if attempt == 3:
                fail(f'{side.name}: file {bucket}/{name}: {getattr(error, "code", type(error).__name__)}')
            time.sleep(2 * attempt)


def copy_files(source, target):
    listed, size = objects(source), 0
    for o in listed:
        content = file_request(source, o['b'], o['n'])
        size += len(content)
        headers = {'x-upsert': 'true', 'content-type': o['m'] or 'application/octet-stream'}
        if o['cc']:
            headers['cache-control'] = o['cc']
        file_request(target, o['b'], o['n'], content, headers)
    # Uploading rewrites who owns a file and when it was made; put the originals back.
    fix = ['set session_replication_role = replica;'] + [
        f"update storage.objects set owner={literal(o['o'])}, owner_id={literal(o['oi'])}, created_at={literal(o['c'])}, "
        f"updated_at={literal(o['u'])} where bucket_id={literal(o['b'])} and name={literal(o['n'])};" for o in listed]
    target.sql('\n'.join(fix))
    log(f'files: {len(listed)} ({size // 1024 // 1024} MB)')


def verify(source, target, rewrite):
    tables, problems = data_tables(source, target)
    wrong = list(problems)
    for table, cols in tables.items():
        if table == 'storage.objects':
            cols = [c for c in cols if c in ('id', 'bucket_id', 'name', 'owner', 'owner_id', 'created_at')]
        a, b = (side.rows("select count(*) n, md5(coalesce(string_agg(h, '' order by h), '')) h from (select md5(x::text) h "
                          f"from (select {select_list(source, table, cols, change)} from {table_name(table)}) x) y")[0]
                for side, change in ((source, rewrite), (target, None)))
        if a != b:
            wrong.append(f'{table}: {a["n"]} rows on {source.name}, {b["n"]} on {target.name}')
    listed = objects(source)
    for o in listed:
        a, b = (hashlib.sha256(file_request(s, o['b'], o['n'])).hexdigest() for s in (source, target))
        if a != b:
            wrong.append(f'file {o["b"]}/{o["n"]} differs')
    there = {(t['name'] or t['id']): t['v'] for t in vault_secrets(target)}
    wrong += [f'vault secret {t["name"] or t["id"]} differs'
              for t in vault_secrets(source) if there.get(t['name'] or t['id']) != t['v']]
    for line in wrong[:30]:
        log(f'DIFFERENT: {line}')
    if wrong:
        fail(f'{len(wrong)} differences')
    log(f'verified: {len(tables)} tables and {len(listed)} files identical')


def main():
    args = [a for a in sys.argv[1:] if a != '--reverse']
    if len(args) != 2 or args[0] not in ('preflight', 'freeze', 'copy', 'verify', 'unfreeze'):
        sys.exit(__doc__)
    with open(args[1]) as f:
        config = json.load(f)
    a, b = ('target', 'source') if '--reverse' in sys.argv else ('source', 'target')
    source, target = Side(a, config[a]), Side(b, config[b])
    rewrite = (f'{source.api}/storage/v1/', f'{target.api}/storage/v1/') if config.get('rewrite_urls') else None
    started = time.time()
    if args[0] == 'preflight':
        preflight(source, target)
    elif args[0] == 'freeze':
        freeze(source)
    elif args[0] == 'unfreeze':
        unfreeze(source)
    elif args[0] == 'copy':
        # On the way back the old side is still frozen, and stays so: stragglers must not write there.
        keep_frozen = frozen(target)
        copy_schema(source, target)
        if keep_frozen:
            freeze(target)  # the application's tables were just made anew
        copy_data(source, target, rewrite)  # runs with triggers off, so the freeze does not stop it
        copy_vault(source, target)
        if keep_frozen:
            target.sql(refuse_function(files_open=True))
        copy_files(source, target)
        if keep_frozen:
            target.sql(refuse_function())
    else:
        verify(source, target, rewrite)
    log(f'{args[0]} done in {time.time() - started:.0f}s')


if __name__ == '__main__':
    main()
