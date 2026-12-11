#!/usr/bin/env python3
"""End-to-end integration test for the whole platform, driven only by a superadmin access token.

This is the answer to "does it still work after the last change": it creates an organization, a
project inside it, brings the project up, uses the database (tables, rows), the API keys, Auth (a
real end user signing in), takes a backup, then deletes the project and the organization — and
asserts each step, with the cleanup it can do itself if something fails halfway.

Run it after every deploy:

    python3 scripts/e2e-platform.py                  # full run, cleans up after itself
    python3 scripts/e2e-platform.py --keep           # leave the project behind for inspection
    python3 scripts/e2e-platform.py --panel https://… --token smbt_…

The token is read from --token, then $PLATFORM_API_TOKEN, then /home/z370n/.secure-upload/platform-api-token.txt.
"""
import argparse
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request

DEFAULT_PANEL = 'https://fmhych0pt0irtksig4kciewg.213.47.80.26.sslip.io'
TOKEN_FILE = '/home/z370n/.secure-upload/platform-api-token.txt'

steps: list[tuple[str, bool, str, float]] = []
context: dict[str, str] = {}
metrics: dict[str, object] = {}
_last = [time.monotonic()]


def record(name: str, ok: bool, detail: str = '') -> bool:
    now = time.monotonic()
    elapsed = now - _last[0]
    steps.append((name, ok, detail, elapsed))
    _last[0] = now
    print(f'  [{"PASS" if ok else "FAIL"}] {name} ({elapsed:.1f}s)'
          + (f' — {detail}' if detail else ''))
    return ok


def call(panel, method, path, token, body=None, timeout=180):
    data = json.dumps(body).encode() if body is not None else None
    headers = {'Authorization': f'Bearer {token}'}
    if data:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(panel + path, data=data, method=method, headers=headers)
    ctx = ssl._create_unverified_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
            raw = r.read().decode()
            return r.status, (json.loads(raw) if raw.strip().startswith(('{', '[')) else raw)
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw
    except Exception as e:
        return 0, f'{type(e).__name__}: {e}'


def public_call(method, url, body=None, headers=None, timeout=60, follow=True):
    data = json.dumps(body).encode() if body is not None else None
    hdrs = dict(headers or {})
    if data:
        hdrs['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    ctx = ssl._create_unverified_context()
    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=ctx),
        *([] if follow else [NoRedirect()]),
    )
    try:
        with opener.open(req, timeout=timeout) as r:
            raw = r.read().decode()
            try:
                return r.status, json.loads(raw)
            except Exception:
                return r.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw
    except Exception as e:
        return 0, f'{type(e).__name__}: {e}'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def sh(cmd, timeout=120):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
    return (r.stdout + r.stderr).strip()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--panel', default=DEFAULT_PANEL)
    ap.add_argument('--token', default=None)
    ap.add_argument('--keep', action='store_true', help='leave the project behind for inspection')
    ap.add_argument('--name', default=None, help='project name (default: e2e-<timestamp>)')
    args = ap.parse_args()

    token = args.token or os.environ.get('PLATFORM_API_TOKEN')
    if not token:
        try:
            with open(TOKEN_FILE) as fh:
                token = [l.split(': ', 1)[1].strip() for l in fh if l.startswith('# token:')][0]
        except Exception:
            print(f'No token: pass --token, set $PLATFORM_API_TOKEN, or write {TOKEN_FILE}')
            return 2

    stamp = time.strftime('%y%m%d%H%M%S')
    project_name = args.name or f'e2e-{stamp}'
    org_name = f'e2e-org-{stamp}'
    print(f'=== end-to-end run: project "{project_name}", organization "{org_name}" ===\n')

    project_id = project_slug = org_id = None

    try:
        # 1. the token itself
        status, body = call(args.panel, 'GET', '/api/platform/organizations', token)
        record('token is accepted by the platform API', status == 200, f'HTTP {status}')
        if status != 200:
            return finish(1)

        # 2. organization
        status, body = call(args.panel, 'POST', '/api/platform/organizations', token,
                            {'name': org_name, 'type': 'Team', 'plan': 'Pro'})
        ok = status == 201 and isinstance(body, dict) and body.get('organization', {}).get('id')
        record('creates an organization', bool(ok), f'HTTP {status}')
        if not ok:
            return finish(1)
        org_id = body['organization']['id']
        context['organization'] = body['organization']['slug']

        # 3. project inside it
        status, body = call(args.panel, 'POST', '/api/platform/projects', token,
                            {'name': project_name, 'organizationId': org_id,
                             # Storage is enabled so the object round-trip below tests the file
                             # backend for real (#163); a slim project has no storage service.
                             'enabledServices': ['storage']})
        ok = status == 201 and isinstance(body, dict) and body.get('project', {}).get('id')
        record('creates a project inside that organization', bool(ok), f'HTTP {status}')
        if not ok:
            return finish(1)
        project_id = body['project']['id']
        project_slug = body['project']['slug']
        context['project'] = project_slug

        # 4. deploy, then wait for the project's own API to answer
        status, body = call(args.panel, 'POST', f'/api/platform/projects/{project_id}/deploy', token,
                            timeout=600)
        record('deploys the project', status == 200, f'HTTP {status}')
        if status != 200:
            return finish(1)

        status, creds = call(args.panel, 'GET', f'/api/projects/{project_id}/credentials', token)
        ok = status == 200 and isinstance(creds, dict)
        record('reads its credentials (API url, keys, database)', bool(ok), f'HTTP {status}')
        if not ok:
            return finish(1)

        # Metrics: what this run actually materialised.
        containers = sh(f"docker ps --format '{{{{.Names}}}}' | grep -c '^{project_slug}-' || true")
        rss = sh(f"docker stats --no-stream --format '{{{{.MemUsage}}}}' "
                 f"$(docker ps --format '{{{{.Names}}}}' | grep '^{project_slug}-' | tr '\n' ' ') 2>/dev/null "
                 f"| awk -F'/' '{{gsub(/[^0-9.]/,\"\",$1); s+=$1}} END {{printf \"%.0f\", s}}'")
        metrics['containers_running'] = int(containers) if containers.isdigit() else containers
        metrics['containers_memory_mib'] = rss

        api_url = creds['api']['url']
        anon = creds['api']['anonKey']
        service = creds['api']['serviceRoleKey']
        context['api'] = api_url

        health = 0
        for _ in range(40):
            health, _b = public_call('GET', f'{api_url}/auth/v1/health',
                                     headers={'apikey': anon, 'Authorization': f'Bearer {anon}'})
            if health in (200, 401):
                break
            time.sleep(6)
        record('the project answers on its own host', health in (200, 401), f'HTTP {health}')

        # 4b. storage round trip (#163): a bucket, an upload and a byte-identical download. The
        # file backend rejected every upload with InvalidKey while GLOBAL_S3_BUCKET was empty.
        storage_headers = {'apikey': service, 'Authorization': f'Bearer {service}'}
        bucket = f'e2e-{stamp}'
        status = 0
        for _ in range(20):
            status, _b = public_call('POST', f'{api_url}/storage/v1/bucket',
                                     body={'name': bucket, 'public': True},
                                     headers=storage_headers)
            if status in (200, 201, 409):
                break
            time.sleep(3)
        record('creates a storage bucket', status in (200, 201, 409), f'HTTP {status}')

        payload = {'probe': 'e2e-storage-163'}
        status, _b = public_call('POST', f'{api_url}/storage/v1/object/{bucket}/probe.json',
                                 body=payload, headers=storage_headers)
        record('uploads an object', status in (200, 201), f'HTTP {status}')

        status, body = public_call('GET',
                                   f'{api_url}/storage/v1/object/public/{bucket}/probe.json')
        record('downloads the object byte-identically',
               status == 200 and body == payload, f'HTTP {status}')

        # 5. database: schema and rows, through the platform SQL endpoint
        create_sql = (
            'create table if not exists e2e_items '
            '(id bigint generated by default as identity primary key, label text not null);'
            "insert into e2e_items (label) values ('first');"
            "notify pgrst, 'reload schema';"
        )
        status, body = call(args.panel, 'POST', f'/api/projects/{project_id}/sql',
                            token, {'sql': create_sql}, timeout=180)
        record('creates a table and writes a row (CREATE TABLE, INSERT)',
               status == 200 and isinstance(body, dict) and body.get('ok'), f'HTTP {status}')

        def count_rows(label: str) -> int | None:
            status, body = call(args.panel, 'POST', f'/api/projects/{project_id}/sql', token,
                                {'sql': 'select count(*) from e2e_items', 'format': 'unaligned'})
            if status != 200 or not isinstance(body, dict):
                return None
            text = (body.get('stdout') or '').strip()
            match = re.match(r'^(\d+)$', text)
            return int(match.group(1)) if match else None

        rows = count_rows('select')
        record('reads the row back (SELECT)', rows == 1, f'rows={rows}')

        # 6. API keys on the data plane: anon for reading, service_role for privileged work
        # The schema cache reload is asynchronous, so give it a moment before asserting.
        for _ in range(10):
            status, body = public_call('GET', f'{api_url}/rest/v1/e2e_items?select=id,label',
                                       headers={'apikey': anon, 'Authorization': f'Bearer {anon}'})
            if status == 200:
                break
            time.sleep(2)
        record('the anon API key reads through the REST API',
               status == 200 and isinstance(body, list) and len(body) == 1, f'HTTP {status}')

        status, body = public_call('POST', f'{api_url}/rest/v1/e2e_items',
                                   {'label': 'written by the service role'},
                                   headers={'apikey': service, 'Authorization': f'Bearer {service}',
                                            'Prefer': 'return=representation'})
        record('the service_role API key writes through the REST API',
               status in (200, 201) and isinstance(body, list) and len(body) == 1, f'HTTP {status}')

        count = count_rows('after write')
        record('the write is visible in the database', count == 2, f'rows={count}')

        # 7. Auth: a real end user, created by the platform and signing in on its own
        email = f'e2e-user-{stamp}@example.com'
        password = 'E2E-Test-Password-2026x'
        status, body = call(args.panel, 'POST', f'/api/projects/{project_id}/auth/users', token,
                            {'email': email, 'password': password, 'emailConfirm': True})
        record('creates an end user in the project Auth', status == 201, f'HTTP {status}')

        status, body = public_call('POST', f'{api_url}/auth/v1/token?grant_type=password',
                                   {'email': email, 'password': password},
                                   headers={'apikey': anon})
        access_token = body.get('access_token') if isinstance(body, dict) else None
        record('the end user signs in and gets a token', status == 200 and bool(access_token),
               f'HTTP {status}')

        if access_token:
            status, who = public_call('GET', f'{api_url}/auth/v1/user',
                                      headers={'apikey': anon,
                                               'Authorization': f'Bearer {access_token}'})
            record('the end user token identifies that user',
                   status == 200 and isinstance(who, dict) and who.get('email') == email,
                   f'HTTP {status}')

        # 7b. social sign-in: configuring a provider must change what the project's Auth does.
        # Asserted on the wire, not on a saved flag: /authorize must send the browser to GitHub with
        # the client id we configured, and must not have done so before.
        probe = f"curl -s -o /dev/null -w '%{{http_code}} %{{redirect_url}}' -H 'apikey: {anon}' '{api_url}/auth/v1/authorize?provider=github'"
        before = sh(probe)
        status, body = call(args.panel, 'POST', f'/api/platform/projects/{project_id}/auth/providers', token,
                            {'provider': 'github', 'enabled': True, 'clientId': 'e2e-client-id', 'secret': 'e2e-client-secret'},
                            timeout=180)
        record('configures GitHub sign-in for the project', status == 200, f'HTTP {status}')
        wait_until = time.monotonic() + 60
        after = sh(probe)
        while 'github.com/login/oauth/authorize' not in after and time.monotonic() < wait_until:
            time.sleep(2)
            after = sh(probe)
        record('Auth now redirects to GitHub with the configured client id',
               'github.com/login/oauth/authorize' in after and 'client_id=e2e-client-id' in after
               and 'github.com' not in before, after.split('&')[0][:90])
        status, body = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/auth/providers', token)
        record('the client secret is never returned', status == 200 and 'e2e-client-secret' not in json.dumps(body))

        # 8. backup
        status, body = call(args.panel, 'POST', f'/api/platform/projects/{project_id}/backups',
                            token, {'kind': 'database'}, timeout=600)
        ok = status == 201 and isinstance(body, dict) and body.get('backup')
        record('takes a database backup', bool(ok), f'HTTP {status}')
        backup_name = body.get('backup', {}).get('fileName') if isinstance(body, dict) else None
        if isinstance(body, dict) and isinstance(body.get('backup'), dict):
            metrics['backup_file'] = body['backup'].get('fileName') or body['backup'].get('id')
            metrics['backup_bytes'] = body['backup'].get('sizeBytes') or body['backup'].get('size')
        db_tables = sh(f"docker exec {project_slug}-db psql -U supabase_admin -d supabase_multitenant "
                       f"-tAc \"select count(*) from pg_tables where schemaname='public'\"")
        metrics['public_tables_at_backup'] = db_tables
        # A dump can be valid, non-empty and still contain nothing: the backup once read the wrong
        # database and reported success. Open the artifact and require the table we wrote.
        if ok and backup_name:
            contents = sh(f"docker exec -i {project_slug}-db pg_restore -l < /data/backups/{project_slug}/{backup_name}")
            record('the backup contains the table the test wrote',
                   'TABLE public e2e_items' in contents, f'{len(contents.splitlines())} toc lines')
        if ok:
            status, listing = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/backups', token)
            record('the backup is listed for the project',
                   status == 200 and len(listing.get('backups', [])) >= 1, f'HTTP {status}')

        # 7c. logs (#151): the panel must show what the project's own services said.
        status, svc = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/logs', token)
        names = svc.get('services', []) if isinstance(svc, dict) else []
        record('lists the project services for the log viewer', status == 200 and 'db' in names and 'rest' in names,
               f'HTTP {status} {names}')
        status, lg = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/logs?service=db&tail=100', token)
        db_lines = lg.get('lines', []) if isinstance(lg, dict) else []
        record('returns recent database log lines', status == 200 and len(db_lines) > 0, f'{len(db_lines)} lines')
        status, bad = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/logs?service=nope', token)
        record('refuses a service the project does not have', status == 404, f'HTTP {status}')
        status, bad = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/logs?service=db;ls', token)
        record('refuses a malformed service name', status == 404, f'HTTP {status}')

        # 7d. usage (#154): measured figures, and they must reflect what the test wrote.
        status, u = call(args.panel, 'GET', f'/api/platform/projects/{project_id}/usage', token)
        usage = u.get('usage', {}) if isinstance(u, dict) else {}
        record('reports the database size and end users',
               status == 200 and (usage.get('databaseBytes') or 0) > 1_000_000 and usage.get('endUsers') == 1,
               f"HTTP {status} db={usage.get('databaseBytes')} users={usage.get('endUsers')}")
        record('reports what the containers use', len(usage.get('containers', [])) >= 5 and usage.get('memoryBytes', 0) > 50_000_000,
               f"{len(usage.get('containers', []))} containers, {usage.get('memoryBytes')} bytes")

        # 8b. restore: the people who signed up must survive losing them. Without this a restore
        # brings the tables back and every end user is gone. Delete the user, restore over the
        # project, and require that same user to sign in again with the same password.
        if ok and backup_name:
            contents = sh(f"docker exec -i {project_slug}-db pg_restore -l < /data/backups/{project_slug}/{backup_name}")
            record('the backup carries the end users', 'TABLE DATA auth users' in contents)
            backup_id = body.get('backup', {}).get('id')
            sh(f"docker exec {project_slug}-db psql -U supabase_admin -d supabase_multitenant "
               f"-c \"delete from auth.users where email='{email}'\"")
            status, _b = public_call('POST', f'{api_url}/auth/v1/token?grant_type=password',
                                     {'email': email, 'password': password}, headers={'apikey': anon})
            record('the deleted end user can no longer sign in', status == 400, f'HTTP {status}')
            status, restored = call(args.panel, 'POST',
                                    f'/api/platform/projects/{project_id}/backups/{backup_id}/restore',
                                    token, {'overwrite': True}, timeout=300)
            record('restores the backup over the project', status == 200, f'HTTP {status} {str(restored)[:200]}')
            status, again = public_call('POST', f'{api_url}/auth/v1/token?grant_type=password',
                                        {'email': email, 'password': password}, headers={'apikey': anon})
            record('the restored end user signs in with the same password',
                   status == 200 and bool(isinstance(again, dict) and again.get('access_token')),
                   f'HTTP {status}')
            count_after = count_rows('after restore')
            record('the project table is back after the restore', count_after == 2, f'rows={count_after}')

        # 8c. export / import (#127): the artifact must leave the platform intact and come back.
        if ok and backup_name and backup_id:
            base = f"{args.panel}/api/platform/projects/{project_id}/backups"
            local = f"/tmp/e2e-{stamp}.dump"
            sh(f"curl -s -o {local} -D {local}.hdr -H 'Authorization: Bearer {token}' {base}/{backup_id}/download")
            downloaded = sh(f"sha256sum {local} | cut -d' ' -f1").strip()
            header_sha = sh(f"grep -i '^x-content-sha256' {local}.hdr | tr -d '\\r' | cut -d' ' -f2").strip()
            on_disk = sh(f"sha256sum /data/backups/{project_slug}/{backup_name} | cut -d' ' -f1").strip()
            record('the backup downloads as a file with the same checksum',
                   bool(downloaded) and downloaded == on_disk == header_sha, f'{downloaded[:12]} / {header_sha[:12]}')
            sh(f"cp {local} {local}.bad && printf 'X' | dd of={local}.bad bs=1 seek=40 conv=notrunc 2>/dev/null")
            bad = sh(f"curl -s -o /dev/null -w '%{{http_code}}' -X POST --data-binary @{local}.bad "
                     f"-H 'Authorization: Bearer {token}' '{base}/import?sha256={downloaded}'")
            record('a corrupted upload is rejected on checksum mismatch', bad.strip() == '422', f'HTTP {bad}')
            plain = sh(f"printf 'select 1;' | curl -s -o /dev/null -w '%{{http_code}}' -X POST --data-binary @- "
                       f"-H 'Authorization: Bearer {token}' '{base}/import'")
            record('a plain SQL file is rejected as not a dump', plain.strip() == '400', f'HTTP {plain}')
            time.sleep(1.2)  # backup file names carry a one-second stamp
            imp = sh(f"curl -s -X POST --data-binary @{local} -H 'Authorization: Bearer {token}' "
                     f"'{base}/import?sha256={downloaded}'")
            try:
                imported = json.loads(imp).get('backup', {})
            except Exception:  # noqa: BLE001
                imported = {}
            record('the downloaded file imports back as a new backup',
                   imported.get('sha256') == downloaded and bool(imported.get('id')), imp[:160])
            if imported.get('id'):
                status, _r = call(args.panel, 'POST', f'/api/platform/projects/{project_id}/backups/{imported["id"]}/restore',
                                  token, {'overwrite': True}, timeout=300)
                again = public_call('POST', f'{api_url}/auth/v1/token?grant_type=password',
                                    {'email': email, 'password': password}, headers={'apikey': anon})[0]
                record('the imported backup restores and the end user still signs in',
                       status == 200 and again == 200, f'restore HTTP {status}, sign-in HTTP {again}')
            sh(f"rm -f {local} {local}.bad {local}.hdr")

        # 8b. key rotation (#153): both halves asserted on the live host. Rotation replaces the
        # JWT secret too, so the old anon key must be rejected and the new one must work.
        status, body = call(args.panel, 'POST', f'/api/projects/{project_id}/keys/rotate', token,
                            timeout=300)
        rotated = status == 200 and isinstance(body, dict) and body.get('ok')
        record('rotates the project API keys and JWT secret', bool(rotated), f'HTTP {status}')

        if rotated:
            status, fresh = call(args.panel, 'GET', f'/api/projects/{project_id}/credentials', token)
            new_anon = fresh['api']['anonKey'] if status == 200 and isinstance(fresh, dict) else ''

            # The gateway is reloaded and services restarted by the rotation; wait for it to settle.
            new_status = 0
            for _ in range(30):
                new_status, _b = public_call(
                    'GET', f'{api_url}/rest/v1/e2e_items?select=id&limit=1',
                    headers={'apikey': new_anon, 'Authorization': f'Bearer {new_anon}'})
                if new_status == 200:
                    break
                time.sleep(3)

            old_status, _b = public_call(
                'GET', f'{api_url}/rest/v1/e2e_items?select=id&limit=1',
                headers={'apikey': anon, 'Authorization': f'Bearer {anon}'})
            record('the old anon key is rejected', old_status == 401, f'HTTP {old_status}')
            record('the new anon key works and differs from the old one',
                   new_status == 200 and new_anon and new_anon != anon,
                   f'HTTP {new_status}')

        # 9. teardown: the project, then the organization
        if args.keep:
            print(f'\n  --keep: leaving {project_slug} and {context.get("organization")} in place')
            record('teardown skipped (--keep)', True)
        else:
            status, body = call(args.panel, 'DELETE', f'/api/platform/projects/{project_id}', token,
                                timeout=600)
            record('deletes the project', status == 200 and body.get('deleted'), f'HTTP {status}')

            gone_containers = sh(f"docker ps -a --format '{{{{.Names}}}}' | grep -c '^{project_slug}-' || true")
            record('its containers are gone', gone_containers.strip() in ('0', ''), f'found {gone_containers}')

            router = sh("docker exec coolify-proxy sh -c "
                        f"'ls /traefik/dynamic/ 2>/dev/null | grep -c {project_slug} || true'")
            record('its router file is gone', router.strip() in ('0', ''), f'found {router}')

            status, _body = call(args.panel, 'GET', f'/api/platform/projects/{project_id}', token)
            record('the project no longer exists', status == 404, f'HTTP {status}')

            status, body = call(args.panel, 'DELETE', f'/api/platform/organizations/{org_id}', token)
            record('deletes the organization', status == 200 and body.get('deleted'), f'HTTP {status}')

    except Exception as error:  # noqa: BLE001 - the point is to report, not to hide
        record('run completed without an unexpected exception', False, f'{type(error).__name__}: {error}')
    finally:
        if not args.keep and project_id:
            # Best effort: never leave a running tenant behind because a check failed earlier.
            if not any('deletes the project' in n and ok for n, ok, _detail, _secs in steps):
                call(args.panel, 'DELETE', f'/api/platform/projects/{project_id}', token, timeout=600)
                print('\n  (cleanup) removed the project after the failure')

    return finish(0 if all(ok for _n, ok, _d, _s in steps) else 1)


def finish(code: int) -> int:
    print('\n=== summary ===')
    for name, ok, detail, secs in steps:
        print(f'  {"PASS" if ok else "FAIL"}  {name:<58} {secs:6.1f}s'
              + (f'  [{detail}]' if detail and not ok else ''))
    passed = sum(1 for _n, ok, _d, _s in steps if ok)
    total = sum(secs for *_r, secs in steps)
    slowest = max(steps, key=lambda s: s[3]) if steps else ('', True, '', 0.0)
    print(f'\n  {passed}/{len(steps)} steps passed  ·  wall clock {total:.0f}s'
          f'  ·  slowest step "{slowest[0]}" ({slowest[3]:.0f}s)')
    if metrics:
        print('  metrics: ' + json.dumps(metrics))
    if context:
        print('  artifacts: ' + json.dumps(context))
    return code


if __name__ == '__main__':
    sys.exit(main())
