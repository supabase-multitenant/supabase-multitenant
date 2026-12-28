#!/usr/bin/env python3
"""Rehearse a move with invented data, on two throwaway projects. Never point this at real data.

    rehearse.py seed <config> <state> [--tables N --users N --files N --mb N]   fill the source
    rehearse.py check <config> <state> [--side target]    use one side the way an application would

`config` is the file move.py takes, with an added "anon_key" on each side.
"""
import argparse, json, os, sys, urllib.error, urllib.request, uuid
from move import Side, file_request, log

PASSWORD = 'Rehearsal-only-1!'
BUCKETS = [('open-box', True), ('owner-box', False), ('plain-box', False)]


def http(side, method, path, token=None, body=None, key='anon_key'):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(side.api + path, data=data, method=method, headers={
        'apikey': getattr(side, key), 'Authorization': f'Bearer {token or getattr(side, key)}',
        'Content-Type': 'application/json', 'Prefer': 'return=representation'})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        return error.code, error.read()[:200].decode(errors='replace')


def sign_in(side, email):
    status, body = http(side, 'POST', '/auth/v1/token?grant_type=password', body={'email': email, 'password': PASSWORD})
    return body if status == 200 else None


def seed(side, state, a):
    tables = a.tables - 1
    rows = max(1, a.mb * 1024 * 1024 // tables // 1300)
    sql = ["create extension if not exists pgcrypto with schema extensions;",
           'create extension if not exists "uuid-ossp" with schema extensions;',
           "create table public.profiles (id uuid primary key references auth.users on delete cascade, name text, created_at timestamptz default now());",
           "alter table public.profiles enable row level security;",
           "create policy own on public.profiles using (id = auth.uid());",
           "create function public.on_signup() returns trigger language plpgsql security definer set search_path = '' as "
           "$f$ begin insert into public.profiles (id, name) values (new.id, new.email) on conflict do nothing; return new; end $f$;",
           "create trigger rehearsal_signup after insert on auth.users for each row execute function public.on_signup();"]
    # Users with real password hashes; three more are made through the sign-in service so they have sessions.
    sql.append(f"""
      with u as (
        insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
          email_change_token_new, email_change)
        select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
          'bulk' || g || '@example.test', extensions.crypt('{PASSWORD}', extensions.gen_salt('bf', 6)), now(),
          '{{"provider":"email","providers":["email"]}}', '{{}}', now(), now(), '', '', '', ''
        from generate_series(1, {a.users - 3}) g returning id, email)
      insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      select id::text, id, jsonb_build_object('sub', id::text, 'email', email), 'email', now(), now(), now() from u;""")
    side.sql('\n'.join(sql))
    emails = [f'live{n}@example.test' for n in (1, 2, 3)]
    for email in emails:
        status, body = http(side, 'POST', '/auth/v1/admin/users', body={'email': email, 'password': PASSWORD, 'email_confirm': True}, key='key')
        assert status == 200, (status, body)
    sessions = {e: sign_in(side, e) for e in emails}
    ids = {e: s['user']['id'] for e, s in sessions.items()}
    sql = []
    for n in range(1, tables + 1):
        t = f'public.item_{n}'
        sql += [f"create table {t} (id bigserial primary key, owner uuid not null references auth.users on delete cascade, "
                "title text not null, body text, meta jsonb default '{}', tags text[], amount numeric(12,2), "
                "at timestamptz default now(), slug text generated always as (lower(title)) stored);",
                f"create index on {t} (owner);", f"alter table {t} enable row level security;",
                f"create policy own on {t} using (owner = auth.uid()) with check (owner = auth.uid());",
                f"with u as (select array_agg(id) ids from auth.users) insert into {t} (owner, title, body, tags, amount) "
                f"select ids[1 + g % cardinality(ids)], 'Row ' || g, repeat(md5(random()::text), 34), array['a', 'é ''q'''], g / 7.0 "
                f"from u, generate_series(1, {rows}) g;",
                f"insert into {t} (owner, title) values ('{ids[emails[0]]}', 'mine'), ('{ids[emails[1]]}', E'tab\\there \\\\ newline\\n.');"]
    sql += ["create view public.item_titles with (security_invoker = true) as select id, title from public.item_1;",
            "create function public.count_items() returns bigint language sql security definer set search_path = '' as 'select count(*) from public.item_1';",
            "revoke all on function public.count_items() from public, anon; grant execute on function public.count_items() to authenticated;",
            "alter publication supabase_realtime add table public.item_1;",
            "revoke all on public.item_2 from anon, authenticated;",
            f"insert into public.profiles (id, name) select gen_random_uuid(), null where false; "
            f"update public.profiles set name = '{side.api}/storage/v1/object/public/open-box/hello.bin' "
            f"where id = '{ids[emails[0]]}';",
            f"select vault.create_secret('rehearsal-secret-value', 'rehearsal');"]
    sql += [f"insert into storage.buckets (id, name, public) values ('{b}', '{b}', {str(p).lower()});" for b, p in BUCKETS]
    sql.append("create policy owner_folder on storage.objects for select to authenticated using "
               "(bucket_id = 'owner-box' and (storage.foldername(name))[1] = auth.uid()::text);")
    side.sql('\n'.join(sql))
    mine = f'{ids[emails[0]]}/private note (1).bin'
    for bucket, name in [('owner-box', mine), ('open-box', 'hello.bin')] + [(BUCKETS[n % 3][0], f'bulk/{n}.bin') for n in range(a.files - 2)]:
        file_request(side, bucket, name, os.urandom(50_000), {'content-type': 'application/octet-stream'})
    json.dump({'emails': emails, 'ids': ids, 'private_file': mine, 'refresh': sessions[emails[0]]['refresh_token'],
               'tables': tables, 'users': a.users}, open(state, 'w'))
    log(f'seeded {a.tables} tables, {rows} rows each, {a.users} users, {a.files} files')


def check(side, state_file):
    state, results = json.load(open(state_file)), {}
    email, me = state['emails'][0], state['ids'][state['emails'][0]]
    status, body = http(side, 'POST', '/auth/v1/token?grant_type=refresh_token', body={'refresh_token': state['refresh']})
    results['session from before still refreshes'] = status == 200
    if status == 200:
        state['refresh'] = body['refresh_token']
    session = sign_in(side, email)
    results['old password signs in'] = bool(session)
    results['bulk user signs in'] = bool(sign_in(side, 'bulk7@example.test'))
    token = session['access_token']
    status, rows = http(side, 'GET', '/rest/v1/item_1?select=owner', token)
    results['row rules: sees own rows only'] = status == 200 and len(rows) > 0 and {r['owner'] for r in rows} == {me}
    results['row rules: visitor sees nothing'] = http(side, 'GET', '/rest/v1/item_1?select=id')[1] == []
    status, row = http(side, 'POST', f"/rest/v1/item_{state['tables']}", token, {'owner': me, 'title': f'after switch {uuid.uuid4().hex[:6]}'})
    results['new row gets a fresh id'] = status == 201
    if status == 201:
        state.setdefault('written', []).append(row[0]['title'])
    results['revoked table stays closed'] = http(side, 'GET', '/rest/v1/item_2?limit=1', token)[0] in (401, 403)
    stored = side.rows(f"select name from public.profiles where id='{me}'")[0]['name']
    results['stored file address points here'] = stored.startswith(side.api + '/storage/v1/')
    results['definer function'] = http(side, 'POST', '/rest/v1/rpc/count_items', token, {})[0] == 200
    results['function closed to visitors'] = http(side, 'POST', '/rest/v1/rpc/count_items', None, {})[0] in (401, 403, 404)
    results['view'] = http(side, 'GET', '/rest/v1/item_titles?limit=1', token)[0] == 200
    results['private file, owner'] = http_bytes(side, f"/storage/v1/object/authenticated/owner-box/{urllib.request.quote(state['private_file'])}", token) == 50_000
    results['private file, visitor refused'] = http_bytes(side, f"/storage/v1/object/authenticated/owner-box/{urllib.request.quote(state['private_file'])}", None) is None
    results['public file'] = http_bytes(side, '/storage/v1/object/public/open-box/hello.bin', None) == 50_000
    status, body = http(side, 'POST', '/auth/v1/admin/users', body={'email': f'new-{uuid.uuid4().hex[:6]}@example.test', 'password': PASSWORD, 'email_confirm': True}, key='key')
    results['new user gets a profile (trigger)'] = status == 200 and side.rows(f"select 1 from public.profiles where id='{body['id']}'") != []
    results['vault secret reads back'] = side.rows("select decrypted_secret v from vault.decrypted_secrets where name='rehearsal'") == [{'v': 'rehearsal-secret-value'}]
    results['realtime publication'] = side.rows("select 1 n from pg_publication_tables where pubname='supabase_realtime' and tablename='item_1'") != []
    if state.get('written', [])[:-1]:
        titles = ', '.join(f"'{t}'" for t in state['written'][:-1])
        found = side.rows(f"select count(*) n from public.item_{state['tables']} where title in ({titles})")[0]['n']
        results['rows written on the other side are here'] = found == len(state['written']) - 1
    json.dump(state, open(state_file, 'w'))
    for name, ok in results.items():
        log(f'{"PASS" if ok else "FAIL"} {name}')
    return all(results.values())


def http_bytes(side, path, token):
    headers = {'apikey': side.anon_key, **({'Authorization': f'Bearer {token}'} if token else {})}
    try:
        with urllib.request.urlopen(urllib.request.Request(side.api + path, headers=headers), timeout=60) as response:
            return len(response.read())
    except urllib.error.HTTPError:
        return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['seed', 'check'])
    parser.add_argument('config')
    parser.add_argument('state')
    parser.add_argument('--side', default='source')
    parser.add_argument('--tables', type=int, default=20)
    parser.add_argument('--users', type=int, default=50)
    parser.add_argument('--files', type=int, default=30)
    parser.add_argument('--mb', type=int, default=20)
    a = parser.parse_args()
    name = 'source' if a.command == 'seed' else a.side
    config = json.load(open(a.config))[name]
    side = Side(name, config)
    side.anon_key = config['anon_key']
    if a.command == 'seed':
        seed(side, a.state, a)
    elif not check(side, a.state):
        sys.exit(1)


if __name__ == '__main__':
    main()
