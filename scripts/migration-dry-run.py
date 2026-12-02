#!/usr/bin/env python3
"""Trial move: rehearse a Cloud -> self-hosted migration with synthetic data only.

Owner's instruction (2026-12-02, "trial move first"): prove the migration mechanics — export,
import into a fresh project, and verify — before touching any real project's data. This script
touches nothing but two scratch projects it creates and deletes itself. No all0e or webboxes.ai
data, no real Supabase Cloud project, is read or written.

It builds a SOURCE project with the shapes a Cloud migration has to carry:
  - an end user with a real password (auth.users + auth.identities, GoTrue's own password hash)
  - a table with Row Level Security: one row each for two different "owners"
  - a SECURITY DEFINER function that reads across RLS (a definer function must keep working)
  - a public storage bucket holding one uploaded file

...dumps it the way a backup already does (public+auth+storage, data-only for the platform
schemas — see backup-restore-list.ts), imports that into a brand-new TARGET project the same way
an operator would (download, then upload as an import — the real cross-host path), restores it,
and then PROVES the result rather than assuming it: row counts, the RLS policy still refuses the
wrong caller, the definer function still bypasses RLS correctly, the old password still signs in,
and the uploaded file is still there with the same bytes.

    python3 scripts/migration-dry-run.py                 # full run, cleans up after itself
    python3 scripts/migration-dry-run.py --keep          # leave both projects for inspection
"""
import argparse
import hashlib
import json
import ssl
import sys
import time
import urllib.error
import urllib.request

DEFAULT_PANEL = 'https://fmhych0pt0irtksig4kciewg.213.47.80.26.sslip.io'
TOKEN_FILE = '/home/z370n/.secure-upload/platform-api-token.txt'

steps: list[tuple[str, bool, str, float]] = []
_last = [time.monotonic()]


def record(name: str, ok: bool, detail: str = '') -> bool:
    now = time.monotonic()
    elapsed = now - _last[0]
    steps.append((name, ok, detail, elapsed))
    _last[0] = now
    print(f'  [{"PASS" if ok else "FAIL"}] {name} ({elapsed:.1f}s)' + (f' — {detail}' if detail else ''))
    return ok


def read_token() -> str:
    import os
    token = os.environ.get('PLATFORM_API_TOKEN')
    if token:
        return token
    try:
        with open(TOKEN_FILE) as fh:
            return [l.split(': ', 1)[1].strip() for l in fh if l.startswith('# token:')][0]
    except Exception:
        raise SystemExit(f'No token: pass --token, set $PLATFORM_API_TOKEN, or write {TOKEN_FILE}')


def call(panel, method, path, token, body=None, raw_body=None, headers=None, timeout=180):
    data = raw_body if raw_body is not None else (json.dumps(body).encode() if body is not None else None)
    hdrs = {'Authorization': f'Bearer {token}', **(headers or {})}
    if body is not None:
        hdrs['Content-Type'] = 'application/json'
    req = urllib.request.Request(panel + path, data=data, method=method, headers=hdrs)
    ctx = ssl._create_unverified_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            raw = r.read()
            try:
                return r.status, json.loads(raw), dict(r.headers)
            except Exception:
                return r.status, raw, dict(r.headers)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw), dict(e.headers)
        except Exception:
            return e.code, raw, dict(e.headers)
    except Exception as e:
        return 0, f'{type(e).__name__}: {e}', {}


def public_call(method, url, body=None, raw_body=None, headers=None, timeout=60):
    data = raw_body if raw_body is not None else (json.dumps(body).encode() if body is not None else None)
    hdrs = dict(headers or {})
    if body is not None and not any(k.lower() == 'content-type' for k in hdrs):
        hdrs['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    ctx = ssl._create_unverified_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            raw = r.read()
            try:
                return r.status, json.loads(raw)
            except Exception:
                return r.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw
    except Exception as e:
        return 0, f'{type(e).__name__}: {e}'


def wait_healthy(panel, project_id, token, tries=40, pause=6):
    for _ in range(tries):
        status, creds, _h = call(panel, 'GET', f'/api/projects/{project_id}/credentials', token)
        if status == 200 and isinstance(creds, dict):
            api_url = creds['api']['url']
            h, _ = public_call('GET', f'{api_url}/auth/v1/health', headers={'apikey': creds['api']['anonKey']})
            if h in (200, 401):
                return creds
        time.sleep(pause)
    return None


def sql(panel, project_id, token, statement, fmt=None):
    body = {'sql': statement}
    if fmt:
        body['format'] = fmt
    return call(panel, 'POST', f'/api/projects/{project_id}/sql', token, body, timeout=180)


def create_and_deploy(panel, token, org_id, name, enabled_services=None) -> tuple[str, str]:
    create_body = {'name': name, 'organizationId': org_id}
    if enabled_services:
        create_body['enabledServices'] = enabled_services
    status, body, _h = call(panel, 'POST', '/api/platform/projects', token, create_body)
    if status != 201 or not isinstance(body, dict):
        raise RuntimeError(f'create project {name}: HTTP {status} {str(body)[:200]}')
    project = body['project']
    pid, slug = project['id'], project['slug']
    status, _b, _h = call(panel, 'POST', f'/api/platform/projects/{pid}/deploy', token, timeout=600)
    if status != 200:
        raise RuntimeError(f'deploy {slug}: HTTP {status}')
    return pid, slug


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--panel', default=DEFAULT_PANEL)
    ap.add_argument('--token', default=None)
    ap.add_argument('--keep', action='store_true', help='leave both projects behind for inspection')
    args = ap.parse_args()
    token = args.token or read_token()
    stamp = str(int(time.time()))

    source_id = target_id = org_id = None
    try:
        print(f'=== trial move dry run ({stamp}) — synthetic data only, no real project touched ===\n')

        status, body, _h = call(args.panel, 'POST', '/api/platform/organizations', token,
                                 {'name': f'migration-dry-run-{stamp}'})
        record('token is accepted; creates a scratch organization', status == 201, f'HTTP {status}')
        if status != 201:
            return finish(1)
        org_id = body['organization']['id']

        # ---- SOURCE: build the shapes a Cloud migration has to carry ----
        source_id, source_slug = create_and_deploy(args.panel, token, org_id, f'mdr-source-{stamp}', ['storage'])
        record('creates and deploys the source (scratch) project', True, source_slug)
        creds = wait_healthy(args.panel, source_id, token)
        record('source project answers on its own host', creds is not None)
        if not creds:
            return finish(1)
        api_url, anon, service = creds['api']['url'], creds['api']['anonKey'], creds['api']['serviceRoleKey']

        email = f'mdr-user-{stamp}@example.com'
        password = 'Migration-Dry-Run-2026x!'
        status, body, _h = call(args.panel, 'POST', f'/api/projects/{source_id}/auth/users', token,
                                 {'email': email, 'password': password, 'emailConfirm': True})
        user_id = (body.get('user') or {}).get('id') if isinstance(body, dict) else None
        record('creates an end user with a real password (auth.users + identities)',
               status == 201 and bool(user_id), f'HTTP {status}')
        if not user_id:
            return finish(1)

        # RLS: a table only its owner can select, plus a decoy row owned by someone else.
        other_user_id = '00000000-0000-0000-0000-000000000000'
        setup_sql = f"""
            create table secrets (
              id bigint generated by default as identity primary key,
              owner uuid not null,
              body text not null
            );
            alter table secrets enable row level security;
            create policy owner_only on secrets for select using (owner = auth.uid());
            insert into secrets (owner, body) values
              ('{user_id}', 'the migrated users own secret'),
              ('{other_user_id}', 'not this ones secret');
            create function secrets_count() returns bigint
              language sql security definer set search_path = public as
              $$ select count(*) from secrets $$;
            grant execute on function secrets_count() to anon, authenticated;
            notify pgrst, 'reload schema';
        """
        status, body, _h = call(args.panel, 'POST', f'/api/projects/{source_id}/sql', token,
                                 {'sql': setup_sql}, timeout=180)
        record('creates an RLS-protected table (2 rows) and a SECURITY DEFINER function',
               status == 200 and isinstance(body, dict) and body.get('ok'), f'HTTP {status} {str(body)[:200]}')

        bucket = 'dryrun'
        # storage starts alongside the rest of the project, not gated by wait_healthy's auth
        # check, so it can lag by a few seconds — retry rather than call it a failure too early.
        status = 0
        for _ in range(6):
            status, _b = public_call('POST', f'{api_url}/storage/v1/bucket',
                                      {'id': bucket, 'name': bucket, 'public': True},
                                      headers={'apikey': service, 'Authorization': f'Bearer {service}'})
            if status in (200, 201):
                break
            time.sleep(5)
        record('creates a public storage bucket', status in (200, 201), f'HTTP {status}')

        file_bytes = f'migration dry run file {stamp}'.encode()
        file_sha = hashlib.sha256(file_bytes).hexdigest()
        status, _b = public_call('POST', f'{api_url}/storage/v1/object/{bucket}/proof.txt', raw_body=file_bytes,
                                  headers={'apikey': service, 'Authorization': f'Bearer {service}',
                                           'Content-Type': 'text/plain'})
        record('uploads a file into the bucket', status in (200, 201), f'HTTP {status}')

        status, dl = public_call('GET', f'{api_url}/storage/v1/object/public/{bucket}/proof.txt')
        record('the file downloads from the source before export', status == 200 and dl == file_bytes, f'HTTP {status}')

        # ---- EXPORT: the same mechanism a real backup uses ----
        status, body, _h = call(args.panel, 'POST', f'/api/platform/projects/{source_id}/backups', token,
                                 {'kind': 'database'}, timeout=120)
        db_backup_id = (body.get('backup') or {}).get('id') if isinstance(body, dict) else None
        record('exports the source database (public+auth+storage, as a backup does)',
               status == 201 and bool(db_backup_id), f'HTTP {status}')

        status, body, _h = call(args.panel, 'POST', f'/api/platform/projects/{source_id}/backups', token,
                                 {'kind': 'storage'}, timeout=120)
        storage_backup_id = (body.get('backup') or {}).get('id') if isinstance(body, dict) else None
        record('exports the source storage volume', status == 201 and bool(storage_backup_id), f'HTTP {status}')
        if not (db_backup_id and storage_backup_id):
            return finish(1)

        # ---- the real cross-host path: download the artifacts, then import them elsewhere ----
        status, db_dump, headers = call(args.panel, 'GET',
                                         f'/api/platform/projects/{source_id}/backups/{db_backup_id}/download', token)
        db_sha = headers.get('X-Content-Sha256') or headers.get('x-content-sha256')
        record('downloads the database export', status == 200 and isinstance(db_dump, bytes), f'HTTP {status}')

        status, storage_tar, headers = call(args.panel, 'GET',
                                             f'/api/platform/projects/{source_id}/backups/{storage_backup_id}/download', token)
        storage_sha = headers.get('X-Content-Sha256') or headers.get('x-content-sha256')
        record('downloads the storage export', status == 200 and isinstance(storage_tar, bytes), f'HTTP {status}')

        # ---- TARGET: a brand-new, empty project ----
        target_id, target_slug = create_and_deploy(args.panel, token, org_id, f'mdr-target-{stamp}', ['storage'])
        record('creates and deploys the target (fresh) project', True, target_slug)
        target_creds = wait_healthy(args.panel, target_id, token)
        record('target project answers on its own host', target_creds is not None)
        if not target_creds:
            return finish(1)
        target_api = target_creds['api']['url']
        target_anon = target_creds['api']['anonKey']

        status, body, _h = call(args.panel, 'POST', f'/api/platform/projects/{target_id}/backups/import',
                                 token, raw_body=db_dump, headers={'Content-Type': 'application/octet-stream'})
        imported_db_id = (body.get('backup') or {}).get('id') if isinstance(body, dict) else None
        imported_db_sha = (body.get('backup') or {}).get('sha256') if isinstance(body, dict) else None
        record('imports the database export into the target, checksum verified',
               status == 201 and imported_db_sha == db_sha, f'HTTP {status} sent={db_sha} got={imported_db_sha}')

        status, body, _h = call(args.panel, 'POST',
                                 f'/api/platform/projects/{target_id}/backups/import?kind=storage',
                                 token, raw_body=storage_tar, headers={'Content-Type': 'application/octet-stream'})
        imported_storage_id = (body.get('backup') or {}).get('id') if isinstance(body, dict) else None
        imported_storage_sha = (body.get('backup') or {}).get('sha256') if isinstance(body, dict) else None
        record('imports the storage export into the target, checksum verified',
               status == 201 and imported_storage_sha == storage_sha,
               f'HTTP {status} sent={storage_sha} got={imported_storage_sha}')
        if not (imported_db_id and imported_storage_id):
            return finish(1)

        # ---- RESTORE ----
        status, body, _h = call(args.panel, 'POST',
                                 f'/api/platform/projects/{target_id}/backups/{imported_db_id}/restore',
                                 token, {'overwrite': True}, timeout=300)
        record('restores the database export into the target', status == 200, f'HTTP {status} {str(body)[:200]}')

        status, body, _h = call(args.panel, 'POST',
                                 f'/api/platform/projects/{target_id}/backups/{imported_storage_id}/restore',
                                 token, {'overwrite': True}, timeout=120)
        record('restores the storage export into the target', status == 200, f'HTTP {status} {str(body)[:200]}')

        # ---- VERIFY: prove it, don't assume it ----
        status, body, _h = sql(args.panel, target_id, token,
                                'select count(*) from secrets', 'unaligned')
        row_count = (body.get('stdout') or '').strip() if isinstance(body, dict) else None
        record('row count matches: both secrets rows arrived', row_count == '2', f'got {row_count!r}')

        status, body = public_call('POST', f'{target_api}/auth/v1/token?grant_type=password',
                                    {'email': email, 'password': password}, headers={'apikey': target_anon,
                                     'Content-Type': 'application/json'})
        access_token = body.get('access_token') if isinstance(body, dict) else None
        record('the migrated user signs in with the SAME password (GoTrue password hash survived)',
               status == 200 and bool(access_token), f'HTTP {status}')

        status, body = public_call('GET', f'{target_api}/rest/v1/secrets?select=body',
                                    headers={'apikey': target_anon, 'Authorization': f'Bearer {access_token or target_anon}'})
        record('RLS still refuses: the signed-in user sees exactly their OWN row, not the decoy',
               status == 200 and isinstance(body, list) and len(body) == 1
               and body[0].get('body') == 'the migrated users own secret', f'HTTP {status} {str(body)[:200]}')

        status, body = public_call('GET', f'{target_api}/rest/v1/secrets?select=body',
                                    headers={'apikey': target_anon})
        record('RLS still refuses: an anonymous caller sees nothing',
               status == 200 and body == [], f'HTTP {status} {str(body)[:200]}')

        status, body = public_call('POST', f'{target_api}/rest/v1/rpc/secrets_count', {},
                                    headers={'apikey': target_anon, 'Content-Type': 'application/json'})
        record('the SECURITY DEFINER function still bypasses RLS correctly (sees both rows)',
               status == 200 and body == 2, f'HTTP {status} {str(body)[:200]}')

        status, dl = public_call('GET', f'{target_api}/storage/v1/object/public/{bucket}/proof.txt')
        record('the uploaded file is present on the target with the SAME bytes',
               status == 200 and dl == file_bytes, f'HTTP {status}')

    except Exception as error:  # noqa: BLE001
        record('run completed without an unexpected exception', False, f'{type(error).__name__}: {error}')
    finally:
        if not args.keep:
            for pid in (source_id, target_id):
                if pid:
                    call(args.panel, 'DELETE', f'/api/platform/projects/{pid}', token, timeout=600)
            if org_id:
                call(args.panel, 'DELETE', f'/api/platform/organizations/{org_id}', token)
            print('\n  (cleanup) removed both scratch projects and the scratch organization')
        else:
            print(f'\n  --keep: left {source_id} (source) and {target_id} (target) in place, org {org_id}')

    return finish(0 if all(ok for _n, ok, _d, _s in steps) else 1)


def finish(code: int) -> int:
    print('\n=== summary ===')
    for name, ok, detail, secs in steps:
        print(f'  {"PASS" if ok else "FAIL"}  {name:<70} {secs:5.1f}s' + (f'  [{detail}]' if detail and not ok else ''))
    passed = sum(1 for _n, ok, _d, _s in steps if ok)
    print(f'\n  {passed}/{len(steps)} steps passed')
    return code


if __name__ == '__main__':
    sys.exit(main())
