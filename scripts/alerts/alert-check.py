#!/usr/bin/env python3
"""Health checks that run outside the panel, from a user timer on the host.

DRY RUN: it writes what it would send to a log. There is no sending code here.
One message when a problem has been seen twice in a row, one when it has been gone twice in a row.
"""
import base64, json, os, socket, ssl, struct, subprocess, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone

HOME = os.environ.get('SBMT_ALERT_DIR', os.path.expanduser('~/.local/share/sbmt-alerts'))
PANEL_URL = os.environ['SBMT_PANEL_URL'].rstrip('/')
PANEL_APP = os.environ.get('SBMT_PANEL_APP', 'fmhych0pt0irtksig4kciewg')  # Coolify's suffix
SHARED = '/data/shared'
CONFIRM = 2
DISK_PERCENT, MEMORY_PERCENT = 85, 10
BACKUP_HOURS, WAL_MINUTES, SLOT_BYTES = 26, 45, 1024 ** 3


def docker(*args):
    try:
        r = subprocess.run(['docker', *args], capture_output=True, text=True, timeout=30)
        return r.returncode, r.stdout.strip()
    except subprocess.TimeoutExpired:
        return 124, ''


def containers():
    code, out = docker('ps', '-a', '--format', '{{.Names}}\t{{.State}}\t{{.Status}}\t{{.Label "com.docker.compose.project"}}')
    if code:
        raise RuntimeError('docker is not answering')
    return [dict(zip(('name', 'state', 'status', 'project'), (line.split('\t') + [''] * 4)[:4])) for line in out.splitlines()]


def env_of(name):
    code, out = docker('inspect', '-f', '{{range .Config.Env}}{{println .}}{{end}}', name)
    return dict(l.split('=', 1) for l in out.splitlines() if '=' in l) if not code else {}


def status_of(url, headers=None):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=20) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception as e:  # never log the URL or headers: they can carry keys
        return type(e).__name__


def realtime_join(host, key):
    """Open the websocket and join a channel, which makes realtime reach the project database."""
    try:
        raw = socket.create_connection((host, 443), timeout=20)
        s = ssl.create_default_context().wrap_socket(raw, server_hostname=host)
        nonce = base64.b64encode(os.urandom(16)).decode()
        s.sendall((f'GET /realtime/v1/websocket?apikey={key}&vsn=1.0.0 HTTP/1.1\r\nHost: {host}\r\n'
                   f'Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {nonce}\r\n'
                   'Sec-WebSocket-Version: 13\r\n\r\n').encode())
        head = b''
        while b'\r\n\r\n' not in head:
            chunk = s.recv(1)
            if not chunk:
                return 'closed'
            head += chunk
        if b' 101 ' not in head.split(b'\r\n')[0]:
            return head.split(b'\r\n')[0].decode()[9:]
        msg = json.dumps({'topic': 'realtime:alert-check', 'event': 'phx_join', 'ref': '1',
                          'payload': {'config': {}, 'access_token': key}}).encode()
        mask = os.urandom(4)
        size = bytes([0x80 | len(msg)]) if len(msg) < 126 else bytes([0x80 | 126]) + struct.pack('>H', len(msg))
        s.sendall(b'\x81' + size + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(msg)))
        reply, end = b'', time.time() + 20
        while time.time() < end:
            chunk = s.recv(4096)
            if not chunk:
                break
            reply += chunk
            if b'"phx_reply"' in reply:
                s.close()
                return 'ok' if b'"status":"ok"' in reply else 'join refused'
        return 'no reply'
    except Exception as e:
        return type(e).__name__


def check_project(slug, mine, problems):
    names = {c['name'] for c in mine}
    for c in mine:
        if c['state'] != 'running':
            problems[f'{slug}/container/{c["name"]}'] = f'{c["name"]} is {c["state"]}'
        elif '(unhealthy)' in c['status']:
            problems[f'{slug}/container/{c["name"]}'] = f'{c["name"]} is unhealthy'
    db = f'{slug}-db'
    if db not in names:
        problems[f'{slug}/database'] = f'{slug}: no database container'
        return
    code, out = docker('exec', db, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-Atc', 'select 1')
    if code or out != '1':
        problems[f'{slug}/database'] = f'{slug}: database does not answer a query'
    env = env_of(f'{slug}-storage') or env_of(f'{slug}-studio')
    anon = env.get('ANON_KEY') or env.get('SUPABASE_ANON_KEY')
    service = env.get('SERVICE_KEY') or env.get('SUPABASE_SERVICE_KEY')
    public = env_of(f'{slug}-auth').get('API_EXTERNAL_URL', '')
    host = urllib.parse.urlparse(public).hostname if public else None
    if not (anon and service and host):
        problems[f'{slug}/config'] = f'{slug}: cannot read its address or keys, API checks skipped'
        return
    checks = [('sign-in', '-auth', '/auth/v1/health'), ('data API', '-rest', '/rest/v1/'),
              ('storage', '-storage', '/storage/v1/bucket')]
    for label, suffix, path in checks:
        if f'{slug}{suffix}' in names:
            got = status_of(f'https://{host}{path}', {'apikey': service, 'Authorization': f'Bearer {service}'})
            if got != 200:
                problems[f'{slug}/{label}'] = f'{slug}: {label} answers {got}'
    if any(c['name'].endswith(f'{slug}-realtime') for c in mine):
        got = realtime_join(host, anon)
        if got != 'ok':
            problems[f'{slug}/realtime'] = f'{slug}: realtime channel join fails ({got})'


def age_minutes(path, field='finishedAt'):
    with open(path) as f:
        data = json.load(f)
    then = datetime.fromisoformat(data[field].replace('Z', '+00:00'))
    return (datetime.now(timezone.utc) - then).total_seconds() / 60, data


def collect(state):
    problems = {}
    all_containers = containers()
    panel_db = next((c['name'] for c in all_containers if c['name'].startswith(f'db-{PANEL_APP}') and c['state'] == 'running'), None)
    got = status_of(f'{PANEL_URL}/auth/login')
    if got != 200:
        problems['platform/panel'] = f'the panel answers {got}'
    rows = None
    if panel_db:
        code, out = docker('exec', panel_db, 'sh', '-c',
                           'psql -U "$POSTGRES_USER" -d supabase_multitenant -AtF" " -c "select slug, status from projects"')
        if not code:
            rows = dict(l.split(' ', 1) for l in out.splitlines())
            state['projects'] = rows
    if rows is None:
        problems['platform/panel-db'] = 'the panel database does not answer'
        rows = state.get('projects', {})
    active = [slug for slug, status in rows.items() if status == 'active']
    for slug in active:
        check_project(slug, [c for c in all_containers if c['project'] == slug], problems)

    if not any(c['name'] == 'smbt-shared-gateway' and c['state'] == 'running' for c in all_containers):
        problems['platform/gateway'] = 'the shared gateway is not running'

    if os.path.exists(f'{SHARED}/pooler.json'):
        wanted = ['smbt-pooler', 'smbt-pooler-meta', *(f'smbt-relay-{slug}' for slug in active)]
        for name in wanted:
            if not any(c['name'] == name and c['state'] == 'running' for c in all_containers):
                problems[f'platform/pooler/{name}'] = f'{name} is not running'

    # Restart loops, on the platform's own containers only.
    ours = [c['name'] for c in all_containers
            if c['project'] in rows or PANEL_APP in c['name'] or c['name'] == 'smbt-shared-gateway'
            or c['name'].endswith('-walreceiver') or c['name'].startswith(('smbt-pooler', 'smbt-relay-'))]
    counts = {}
    if ours:
        _, out = docker('inspect', '-f', '{{.Name}} {{.RestartCount}} {{.State.Status}}', *ours)
        for line in out.splitlines():
            name, count, status = line.lstrip('/').split()
            counts[name] = int(count)
            if status == 'restarting' or int(count) - state.get('restarts', {}).get(name, int(count)) >= 3:
                problems[f'platform/restarts/{name}'] = f'{name} keeps restarting ({count} restarts)'
    state['restarts'] = counts

    # A process killed for memory does not restart its container, so count the kernel's own tally.
    kills = {}
    if ours:
        _, out = docker('inspect', '-f', '{{.Id}} {{.Name}}', *ours)
        for line in out.splitlines():
            cid, name = line.split()
            try:
                with open(f'/sys/fs/cgroup/system.slice/docker-{cid}.scope/memory.events') as f:
                    kills[name.lstrip('/')] = int(dict(l.split() for l in f)['oom_kill'])
            except OSError:
                continue
    for name, count in kills.items():
        if count > state.get('kills', {}).get(name, count):
            state.setdefault('killed_at', {})[name] = time.time()
    for name, at in list(state.get('killed_at', {}).items()):
        if name in kills and time.time() - at < 3600:  # reported once, over an hour after the last kill
            problems[f'platform/memory-kill/{name}'] = f'{name} had a process killed for lack of memory'
        else:
            del state['killed_at'][name]
    state['kills'] = kills

    disk = os.statvfs('/data')
    used = 100 - disk.f_bavail * 100 // disk.f_blocks
    if used >= DISK_PERCENT:
        problems['host/disk'] = f'the disk is {used}% full'
    memory = dict(l.split(':', 1) for l in open('/proc/meminfo'))
    free = int(memory['MemAvailable'].split()[0]) * 100 // int(memory['MemTotal'].split()[0])
    if free < MEMORY_PERCENT:
        problems['host/memory'] = f'only {free}% of memory is available'

    try:
        minutes, run = age_minutes(f'{SHARED}/backup-vault.status.json')
        if run.get('failed'):
            problems['backup/failed'] = 'the last backup failed for: ' + ', '.join(f['slug'] for f in run['failed'])
        if minutes > BACKUP_HOURS * 60:
            problems['backup/old'] = f'the last backup is {int(minutes / 60)} hours old'
    except Exception:
        problems['backup/old'] = 'no backup status can be read'

    try:
        with open(f'{SHARED}/pitr.json') as f:
            pitr = json.load(f)
    except FileNotFoundError:
        pitr = []
    pitr = pitr if isinstance(pitr, list) else pitr.get('projects', [])
    for slug in pitr:
        code, out = docker('exec', f'{slug}-db', 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-Atc',
                           "select active::int, pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)::bigint "
                           "from pg_replication_slots where slot_name='smbt_wal'")
        if code or '|' not in out:
            problems[f'{slug}/wal'] = f'{slug}: point-in-time recovery is on but has no replication slot'
            continue
        on, held = out.split('|')
        if on != '1':
            problems[f'{slug}/wal'] = f'{slug}: the write-ahead log is not being streamed'
        elif int(held) > SLOT_BYTES:
            problems[f'{slug}/wal'] = f'{slug}: the log slot holds back {int(held) // 1024 ** 2} MB'
    if pitr:
        try:
            minutes, _ = age_minutes(f'{SHARED}/wal-shipped.json')
            if minutes > WAL_MINUTES:
                problems['backup/wal-old'] = f'no write-ahead log has reached the backup for {int(minutes)} minutes'
        except Exception:
            problems['backup/wal-old'] = 'no record of the write-ahead log reaching the backup'
    return problems


def update(state, problems, say):
    """One message per problem and one when it is over."""
    seen = state.setdefault('seen', {})
    for key, text in problems.items():
        p = seen.setdefault(key, {'bad': 0, 'good': 0, 'sent': False})
        p.update(bad=p['bad'] + 1, good=0, text=text)
        if not p['sent'] and p['bad'] >= CONFIRM:
            p['sent'] = True
            say(f'PROBLEM  {text}')
    for key in [k for k in seen if k not in problems]:
        p = seen[key]
        p.update(good=p['good'] + 1, bad=0)
        if not p['sent']:
            del seen[key]
        elif p['good'] >= CONFIRM:
            say(f'OVER     {p["text"]}')
            del seen[key]


def main():
    os.makedirs(HOME, mode=0o700, exist_ok=True)
    path = f'{HOME}/state.json'
    try:
        with open(path) as f:
            state = json.load(f)
    except (FileNotFoundError, ValueError):
        state = {}

    def say(text):
        line = f'{datetime.now(timezone.utc):%Y-%m-%d %H:%M:%SZ}  would send: {text}'
        print(line)
        with open(f'{HOME}/alerts.log', 'a') as f:
            f.write(line + '\n')

    try:
        problems = collect(state)
    except Exception as e:
        problems = {'platform/checker': f'the checks could not run: {e}'}
    update(state, problems, say)
    with open(path + '.tmp', 'w') as f:
        json.dump(state, f)
    os.replace(path + '.tmp', path)
    print(f'{len(problems)} problem(s) now:', *sorted(problems.values()), sep='\n  ')


if __name__ == '__main__':
    main()
