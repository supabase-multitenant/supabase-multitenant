/**
 * The backup vault: everything needed to rebuild the platform on another machine, encrypted.
 *
 * One restic repository holds, per snapshot:
 *   - a physical copy of every project database (pg_basebackup: all schemas, roles, grants,
 *     extensions, publications) and its `/etc/postgresql-custom` (the pgsodium root key)
 *   - every project's directory: compose file, secrets, and stored files with their extended
 *     attributes, where the storage service keeps content types
 *   - the panel's own database and the secrets it runs with
 *
 * Where it goes is a setting (`BACKUP_VAULT_REPOSITORY`, any restic repository string). The key is
 * `BACKUP_VAULT_KEY`, or is generated into `<data>/shared/backup-vault.key`. The key is not in the
 * vault: **a copy of it must be kept off this machine**, or the vault cannot be opened.
 */
import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { getBackupsBasePath, getCoreBasePath, getProjectsBasePath } from './paths'
import { must, run } from './shell'

/** Every copy of the last 15 days, the time the write-ahead log is kept: an earlier copy of a day is what a restore to earlier that day starts from. */
export const VAULT_KEEP = ['--keep-within', '15d', '--keep-daily', '14', '--keep-weekly', '8']

/** Secrets the panel was started with, needed to bring the same panel up elsewhere. */
export const PANEL_SECRET_NAMES = [
  'DATABASE_URL',
  'NEXTAUTH_SECRET',
  'AUTH_SECRET',
  'SERVICE_PASSWORD_NEXTAUTHSECRET',
  'SERVICE_PASSWORD_POSTGRES',
  'SHARED_GATEWAY_BASIC_AUTH',
  'AUTH_URL',
  'AUTH_GOOGLE_ID',
  'AUTH_GOOGLE_SECRET',
  'AUTH_GITHUB_ID',
  'AUTH_GITHUB_SECRET',
  'PLATFORM_SMTP_HOST',
  'PLATFORM_SMTP_PORT',
  'PLATFORM_SMTP_USER',
  'PLATFORM_SMTP_PASS',
  'PLATFORM_SMTP_FROM',
]

export interface VaultPaths {
  data: string
  staging: string
  keyFile: string
  repository: string
}

export function vaultPaths(env: Record<string, string | undefined> = process.env): VaultPaths {
  const data = path.dirname(getBackupsBasePath())
  return {
    data,
    staging: path.join(data, 'vault-staging'),
    keyFile: path.join(data, 'shared', 'backup-vault.key'),
    repository: env.BACKUP_VAULT_REPOSITORY || path.join(data, 'backup-vault'),
  }
}

/** restic arguments for one snapshot. A running database's live files are never copied raw. */
export function snapshotArgs(
  paths: VaultPaths,
  projectsPath: string,
  runningSlugs: string[],
  extraPaths: string[] = []
): string[] {
  return [
    'backup',
    '--tag',
    'platform',
    ...runningSlugs.flatMap((slug) => [
      '--exclude',
      path.join(projectsPath, slug, 'docker', 'volumes', 'db', 'data'),
    ]),
    // What a point-in-time restore kept of the database it replaced.
    '--exclude',
    'data.before-restore',
    '--exclude',
    paths.keyFile,
    paths.staging,
    projectsPath,
    path.join(paths.data, 'shared'),
    ...extraPaths,
  ]
}

async function vaultKey(keyFile: string): Promise<string> {
  if (process.env.BACKUP_VAULT_KEY) return process.env.BACKUP_VAULT_KEY
  await fs.mkdir(path.dirname(keyFile), { recursive: true })
  try {
    await fs.writeFile(keyFile, randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  return (await fs.readFile(keyFile, 'utf8')).trim()
}

async function dumpProjectDatabase(slug: string, directory: string): Promise<void> {
  const container = `${slug}-db`
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  // A physical copy is a replication connection. The rule is local-only; the file lives in the
  // container layer, so it is re-added after a recreate. A reload, never a restart.
  await must(`replication rule for ${slug}`, 'docker', [
    'exec',
    container,
    'sh',
    '-c',
    'f=/etc/postgresql/pg_hba.conf; grep -q "^local replication supabase_admin" $f || ' +
      '{ echo "local replication supabase_admin trust" >> $f && ' +
      'psql -U supabase_admin -d postgres -qc "select pg_reload_conf()" >/dev/null && sleep 1; }',
  ])
  await must(
    `database copy of ${slug}`,
    'docker',
    ['exec', container, 'pg_basebackup', '-U', 'supabase_admin', '-D', '-', '-Ft', '-X', 'fetch', '-c', 'fast'],
    { stdoutFile: path.join(directory, 'base.tar') }
  )
  await must(
    `database keys of ${slug}`,
    'docker',
    ['exec', container, 'tar', '-C', '/etc/postgresql-custom', '-cf', '-', '.'],
    { stdoutFile: path.join(directory, 'db-config.tar') }
  )
}

async function dumpPanel(directory: string): Promise<void> {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  const url = new URL(process.env.DATABASE_URL ?? '')
  await must(
    'panel database dump',
    'pg_dump',
    ['-Fc', '-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username), url.pathname.slice(1)],
    {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
      stdoutFile: path.join(directory, 'panel.dump'),
    }
  )
  // The database's roles are not part of a database dump, and the panel has two of its own.
  await must(
    'panel roles dump',
    'pg_dumpall',
    ['--roles-only', '-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username), '-l', url.pathname.slice(1)],
    {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
      stdoutFile: path.join(directory, 'roles.sql'),
    }
  )
  const secrets = PANEL_SECRET_NAMES.filter((name) => process.env[name]).map(
    (name) => `${name}=${process.env[name]}`
  )
  await fs.writeFile(path.join(directory, 'panel.env'), `${secrets.join('\n')}\n`, { mode: 0o600 })
}

export interface VaultRun {
  snapshot: string
  projects: string[]
  failed: { slug: string; error: string }[]
  finishedAt: string
}

// One run at a time: they share the staging directory.
let inFlight: Promise<VaultRun> | null = null

/** Take one snapshot. A project that cannot be copied is reported, and does not stop the rest. */
export function runVault(projects: { slug: string }[]): Promise<VaultRun> {
  return (inFlight ??= snapshot(projects).finally(() => (inFlight = null)))
}

/** Wait for a snapshot that is under way, so that the next one asked for is a new one. */
export async function settleVault(): Promise<void> {
  await inFlight?.catch(() => undefined)
}

/** The platform snapshots, oldest first. */
export async function vaultSnapshots(): Promise<{ id: string; at: number }[]> {
  const env = await vaultEnv(vaultPaths())
  if ((await run('restic', ['cat', 'config'], { env })).code !== 0) return []
  // Not through `run`'s capture, which keeps only the end of long output.
  const file = path.join(vaultPaths().data, 'shared', `snapshots-${randomBytes(4).toString('hex')}.json`)
  try {
    await must('listing snapshots', 'restic', ['snapshots', '--tag', 'platform', '--json'], { env, stdoutFile: file })
    const all = JSON.parse(await fs.readFile(file, 'utf8')) as { short_id: string; time: string }[]
    return all.map((s) => ({ id: s.short_id, at: Date.parse(s.time) })).sort((a, b) => a.at - b.at)
  } finally {
    await fs.rm(file, { force: true })
  }
}

/** Write one project's database copy out of a snapshot; false when the snapshot has none. */
export async function dumpBaseCopy(snapshot: string, slug: string, to: string): Promise<boolean> {
  const paths = vaultPaths()
  const inside = path.join(paths.staging, 'projects', slug, 'base.tar')
  const result = await run('restic', ['dump', snapshot, inside], { env: await vaultEnv(paths), stdoutFile: to })
  return result.code === 0
}

async function vaultEnv(paths: VaultPaths): Promise<NodeJS.ProcessEnv> {
  return {
    ...process.env,
    RESTIC_REPOSITORY: paths.repository,
    RESTIC_PASSWORD: await vaultKey(paths.keyFile),
    RESTIC_CACHE_DIR: path.join(paths.data, 'vault-cache'),
  }
}

/** Send the collected write-ahead log to the vault. Small and frequent: it sets the data at risk. */
export async function shipWal(): Promise<boolean> {
  const paths = vaultPaths()
  const directory = path.join(paths.data, 'wal')
  if (!(await fs.stat(directory).catch(() => null))) return false
  const env = await vaultEnv(paths)
  // Before the first platform snapshot there is no repository, and nothing to replay the log onto.
  if ((await run('restic', ['cat', 'config'], { env })).code !== 0) return false
  await must('log snapshot', 'restic', ['backup', '--tag', 'wal', directory], { env })
  await must('pruning log snapshots', 'restic', ['forget', '--tag', 'wal', '--keep-within', '14d', '--prune'], { env })
  // Read by the alert checks: a shipment that quietly stops must not go unnoticed.
  await fs.writeFile(path.join(paths.data, 'shared', 'wal-shipped.json'), JSON.stringify({ finishedAt: new Date().toISOString() }))
  return true
}

async function snapshot(projects: { slug: string }[]): Promise<VaultRun> {
  const paths = vaultPaths()
  const env = await vaultEnv(paths)

  // Staging holds plaintext secrets and database copies: owner-only, and gone afterwards.
  await fs.rm(paths.staging, { recursive: true, force: true })
  await fs.mkdir(paths.staging, { recursive: true, mode: 0o700 })
  try {
    const running: string[] = []
    const copied: string[] = []
    const failed: VaultRun['failed'] = []
    for (const { slug } of projects) {
      const state = await run('docker', ['inspect', '-f', '{{.State.Running}}', `${slug}-db`])
      // A stopped database is consistent on disk, so its data directory goes in as it is.
      if (state.stdout.trim() !== 'true') {
        // Its keys live in a volume, not in the project directory. `docker cp` reads a stopped one.
        if (state.code !== 0) continue
        const directory = path.join(paths.staging, 'projects', slug)
        await fs.mkdir(directory, { recursive: true, mode: 0o700 })
        const keys = await run('docker', ['cp', `${slug}-db:/etc/postgresql-custom/.`, '-'], {
          stdoutFile: path.join(directory, 'db-config.tar'),
        })
        if (keys.code !== 0) failed.push({ slug, error: keys.stderr })
        continue
      }
      running.push(slug)
      try {
        await dumpProjectDatabase(slug, path.join(paths.staging, 'projects', slug))
        copied.push(slug)
      } catch (error) {
        failed.push({ slug, error: error instanceof Error ? error.message : String(error) })
      }
    }
    await dumpPanel(path.join(paths.staging, 'panel'))

    if ((await run('restic', ['cat', 'config'], { env })).code !== 0) {
      await must('creating the vault', 'restic', ['init'], { env })
    }
    // The compose files and gateway templates the panel was running with. Without them a rebuilt
    // machine has no gateway to write, and would fetch whatever upstream has by then.
    const core = path.join(getCoreBasePath(), 'docker')
    const extra = await fs.access(core).then(() => [core], () => [])
    const output = await must(
      'snapshot',
      'restic',
      [...snapshotArgs(paths, getProjectsBasePath(), running, extra), '--json'],
      { env }
    )
    const summary = output
      .split('\n')
      .reverse()
      .find((line) => line.includes('"snapshot_id"'))
    const snapshot = summary ? (JSON.parse(summary).snapshot_id as string) : ''
    await must('pruning the vault', 'restic', ['forget', '--tag', 'platform', ...VAULT_KEEP, '--prune'], { env })

    const result = { snapshot, projects: copied, failed, finishedAt: new Date().toISOString() }
    await fs.writeFile(path.join(paths.data, 'shared', 'backup-vault.status.json'), JSON.stringify(result))
    return result
  } finally {
    await fs.rm(paths.staging, { recursive: true, force: true })
  }
}

/** When the last snapshot finished, or 0 when there has never been one. */
export async function lastVaultRun(): Promise<number> {
  try {
    const file = path.join(vaultPaths().data, 'shared', 'backup-vault.status.json')
    return Date.parse(JSON.parse(await fs.readFile(file, 'utf8')).finishedAt) || 0
  } catch {
    return 0
  }
}
