/**
 * Point-in-time recovery: stream each project's write-ahead log out of its database as it is
 * written, and ship it to the vault every few minutes.
 *
 * A small `pg_receivewal` container shares the database container's network, so nothing about the
 * database has to restart. It is switched on per project and is fully reversible: enabling adds one
 * loopback-only replication rule, a replication slot and a cap on how much log the slot may hold
 * back; disabling removes all three and the container.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { getBackupsBasePath } from './paths'
import { must, run } from './shell'

export const WAL_SLOT = 'smbt_wal'
/** The database drops the slot's hold past this, rather than filling the disk. */
export const WAL_HOLD_LIMIT = '2GB'
export const WAL_KEEP_DAYS = 15

const HBA = '/etc/postgresql/pg_hba.conf'
const HBA_RULE = 'host replication supabase_admin 127.0.0.1/32 trust'

const dataPath = () => path.dirname(getBackupsBasePath())
export const walDirectory = (slug: string) => path.join(dataPath(), 'wal', slug)
const settingFile = () => path.join(dataPath(), 'shared', 'pitr.json')
export const receiverName = (slug: string) => `${slug}-walreceiver`

export async function pitrProjects(): Promise<string[]> {
  try {
    const list = JSON.parse(await fs.readFile(settingFile(), 'utf8'))
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string') : []
  } catch {
    return []
  }
}

/**
 * The log is kept in eras. One runs while the stream is unbroken; switching off or restoring ends it,
 * and it moves to `wal/_history/<slug>/<start>-<end>`, from where those times can still be restored.
 */
export const walHistory = (slug: string) => path.join(dataPath(), 'wal', '_history', slug)
const sinceFile = () => path.join(dataPath(), 'shared', 'pitr-since.json')

async function sinceAll(): Promise<Record<string, number>> {
  try {
    return JSON.parse(await fs.readFile(sinceFile(), 'utf8'))
  } catch {
    return {}
  }
}

export async function setEraStart(slug: string, at: number | null): Promise<void> {
  const all = await sinceAll()
  if (at === null) delete all[slug]
  else all[slug] = at
  await fs.mkdir(path.dirname(sinceFile()), { recursive: true })
  await fs.writeFile(sinceFile(), JSON.stringify(all))
}

/** When the running era began. A project switched on before eras were recorded: its oldest log. */
export async function eraStart(slug: string): Promise<number> {
  const known = (await sinceAll())[slug]
  if (known) return known
  const directory = walDirectory(slug)
  const times = await Promise.all(
    (await fs.readdir(directory).catch(() => [] as string[])).map(async (name) => (await fs.stat(path.join(directory, name))).mtimeMs)
  )
  const start = times.length ? Math.floor(Math.min(...times)) : Date.now()
  await setEraStart(slug, start)
  return start
}

export async function endEra(slug: string, now = Date.now()): Promise<void> {
  const directory = walDirectory(slug)
  if ((await fs.readdir(directory).catch(() => [])).length === 0) return
  const target = path.join(walHistory(slug), `${await eraStart(slug)}-${now}`)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.rename(directory, target)
}

/** While a restore has the database apart, nothing may start a stream for it. */
const shared = globalThis as unknown as { smbtRestoring?: Set<string> }
export const restoring = (shared.smbtRestoring ??= new Set<string>())

async function record(slug: string, enabled: boolean): Promise<void> {
  const others = (await pitrProjects()).filter((s) => s !== slug)
  await fs.mkdir(path.dirname(settingFile()), { recursive: true })
  await fs.writeFile(settingFile(), JSON.stringify(enabled ? [...others, slug] : others))
}

const sql = (slug: string, statement: string) =>
  must(`${slug}: ${statement.slice(0, 40)}`, 'docker', [
    'exec', `${slug}-db`, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', statement,
  ])

export function receiverArgs(slug: string, image: string, directory: string): string[] {
  return [
    'run', '-d', '--name', receiverName(slug), '--restart', 'unless-stopped',
    '--network', `container:${slug}-db`, '--no-healthcheck', '--cpus', '0.5', '--memory', '128m',
    '--label', `smbt.walreceiver=${slug}`,
    '-v', `${directory}:/wal`, '--entrypoint', 'pg_receivewal', image,
    '-h', '127.0.0.1', '-p', '$PGPORT', '-U', 'supabase_admin', '--slot', WAL_SLOT, '-D', '/wal',
  ]
}

/**
 * The database's port, out of `true <id> <image> ENV=…` with one variable per line. The first
 * variable shares its line with the image, and their order is not fixed, so no line anchor.
 */
export const databasePort = (inspected: string): string => inspected.match(/(?:^|\s)PGPORT=(\d+)$/m)?.[1] ?? '5432'

/** Make the stream exist. Safe to call again and again; a recreated database gets a new receiver. */
export async function ensureReceiver(slug: string): Promise<void> {
  if (restoring.has(slug)) return
  const db = `${slug}-db`
  const info = await must(`${slug}: inspect`, 'docker', [
    'inspect', '-f', '{{.State.Running}} {{.Id}} {{.Config.Image}} {{range .Config.Env}}{{println .}}{{end}}', db,
  ])
  const [running, id, image] = info.split(/\s+/)
  if (running !== 'true') return
  const port = databasePort(info)

  await must(`${slug}: replication rule`, 'docker', [
    'exec', db, 'sh', '-c',
    `grep -qxF "${HBA_RULE}" ${HBA} || { echo "${HBA_RULE}" >> ${HBA} && ` +
      'psql -U supabase_admin -d postgres -qc "select pg_reload_conf()" >/dev/null && sleep 1; }',
  ])
  await sql(slug, `alter system set max_slot_wal_keep_size = '${WAL_HOLD_LIMIT}'`)
  await sql(slug, 'select pg_reload_conf()')
  await sql(
    slug,
    `select pg_create_physical_replication_slot('${WAL_SLOT}', true) where not exists ` +
      `(select 1 from pg_replication_slots where slot_name = '${WAL_SLOT}')`
  )

  const state = await run('docker', [
    'inspect', '-f', '{{.State.Running}} {{.HostConfig.NetworkMode}} {{.State.StartedAt}} {{join .Args " "}}', receiverName(slug),
  ])
  const dbStarted = await must(`${slug}: inspect`, 'docker', ['inspect', '-f', '{{.State.StartedAt}}', db])
  const [up, network, since] = state.stdout.trim().split(' ')
  // One started for another port only crash-loops, which counts as running.
  const rightPort = state.stdout.includes(` -p ${port} `)
  // A restarted database has a new network namespace, and the old receiver stays in the old one.
  if (up === 'true' && rightPort && network === `container:${id}` && Date.parse(since) > Date.parse(dbStarted.trim())) return
  await run('docker', ['rm', '-f', receiverName(slug)])
  await fs.mkdir(walDirectory(slug), { recursive: true, mode: 0o700 })
  await must(`${slug}: log receiver`, 'docker', receiverArgs(slug, image, walDirectory(slug)).map((a) => (a === '$PGPORT' ? port : a)))
}

export async function enablePitr(slug: string): Promise<void> {
  const already = (await pitrProjects()).includes(slug)
  await ensureReceiver(slug)
  if (!already) await setEraStart(slug, Date.now())
  await record(slug, true)
}

/** Undo everything `enablePitr` did. The collected log stays until it ages out. */
export async function disablePitr(slug: string): Promise<void> {
  await record(slug, false)
  await run('docker', ['rm', '-f', receiverName(slug)])
  await sql(slug, `select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name = '${WAL_SLOT}' and not active`)
  await sql(slug, 'alter system reset max_slot_wal_keep_size')
  await must(`${slug}: remove rule`, 'docker', ['exec', `${slug}-db`, 'sed', '-i', `/^${HBA_RULE.replace(/\//g, '\\/')}$/d`, HBA])
  await sql(slug, 'select pg_reload_conf()')
  await endEra(slug)
  await setEraStart(slug, null)
}

/** Drop log older than any database copy it could be replayed onto. */
export async function pruneWal(slug: string, now = Date.now()): Promise<number> {
  const expired = async (file: string) => now - (await fs.stat(file)).mtimeMs > WAL_KEEP_DAYS * 86_400_000
  const directory = walDirectory(slug)
  let removed = 0
  for (const name of await fs.readdir(directory).catch(() => [] as string[])) {
    if (!/^[0-9A-F]{24}$/.test(name)) continue
    const file = path.join(directory, name)
    if (await expired(file)) {
      await fs.rm(file)
      removed++
    }
  }
  for (const era of await fs.readdir(walHistory(slug)).catch(() => [] as string[])) {
    const ended = Number(era.split('-')[1])
    if (now - ended > WAL_KEEP_DAYS * 86_400_000) await fs.rm(path.join(walHistory(slug), era), { recursive: true, force: true })
  }
  return removed
}
