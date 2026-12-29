/**
 * Restoring a project's database to a moment: a copy of it from the vault, taken before that moment,
 * with the write-ahead log replayed up to it. It happens in place. The data directory it replaces is
 * kept beside it, and is put back if the recovery does not finish.
 *
 * Stored files are not part of it, as on Cloud.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { prisma } from './db'
import { getBackupsBasePath } from './paths'
import { must, run } from './shell'
import { dumpBaseCopy, runVault, settleVault, vaultSnapshots } from './vault'
import { disablePitr, enablePitr, endEra, ensureReceiver, eraStart, pitrProjects, receiverName, restoring, setEraStart, walDirectory, walHistory } from './wal'

export class PitrError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
  }
}

/** A numeric offset: at startup the server does not know abbreviations such as `Z` yet, and refuses to start. */
export const recoveryTime = (at: Date) => at.toISOString().replace('T', ' ').replace('Z', '+00')

export interface Era {
  from: number
  to: number
  directory: string
  current: boolean
}

export interface RestoreWindow {
  from: string
  to: string
}

/** The times each era can restore to: from the first copy taken in it to its end. */
export function restorableWindows(eras: Era[], copies: { at: number }[]): (Era & { first: number })[] {
  return eras
    .map((era) => ({ ...era, first: copies.find((c) => c.at >= era.from && c.at < era.to)?.at ?? 0 }))
    .filter((era) => era.first > 0)
    .sort((a, b) => a.from - b.from)
}

/** The era to restore `target` from, and its copies taken before it, newest first. */
export function planRestore(eras: Era[], copies: { id: string; at: number }[], target: number) {
  // Where eras overlap a time, the later one is what the database held.
  const era = [...restorableWindows(eras, copies)].reverse().find((w) => target >= w.first && target <= w.to)
  if (!era) return null
  const usable = copies.filter((c) => c.at >= era.from && c.at <= target && c.at < era.to)
  return usable.length ? { era, copies: usable.reverse() } : null
}

async function eras(slug: string): Promise<Era[]> {
  const past = (await fs.readdir(walHistory(slug)).catch(() => [] as string[]))
    .filter((name) => /^\d+-\d+$/.test(name))
    .map((name) => {
      const [from, to] = name.split('-').map(Number)
      return { from, to, directory: path.join(walHistory(slug), name), current: false }
    })
  if (!(await pitrProjects()).includes(slug)) return past
  return [...past, { from: await eraStart(slug), to: Date.now(), directory: walDirectory(slug), current: true }]
}

async function dataDirectory(slug: string): Promise<string> {
  const out = await must(`${slug}: find the data directory`, 'docker', [
    'inspect', '-f', '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Source}}{{end}}{{end}}', `${slug}-db`,
  ])
  const directory = out.trim()
  if (!directory) throw new PitrError('This project keeps its database somewhere a restore cannot reach', 409)
  return directory
}

const keptBeside = (data: string) => `${data}.before-restore`

export async function pitrStatus(slug: string) {
  const enabled = (await pitrProjects()).includes(slug)
  const windows = restorableWindows(await eras(slug), await vaultSnapshots())
  const data = await dataDirectory(slug).catch(() => null)
  return {
    enabled,
    windows: windows.map((w): RestoreWindow => ({ from: new Date(w.first).toISOString(), to: new Date(w.to).toISOString() })),
    keptCopy: Boolean(data) && Boolean(await fs.stat(keptBeside(data!)).catch(() => null)),
    restoring: restoring.has(slug),
  }
}

const allSlugs = () => prisma.project.findMany({ select: { slug: true } })

/** Switch on, and take the first copy at once, so there is something to restore from now on. */
export async function setPitr(slug: string, enabled: boolean): Promise<void> {
  if (!enabled) return disablePitr(slug)
  await settleVault()
  await enablePitr(slug)
  const taken = await runVault(await allSlugs())
  const failed = taken.failed.find((f) => f.slug === slug)
  if (failed) throw new PitrError(`Switched on, but the first copy failed: ${failed.error.slice(-200)}`, 500)
}

export async function discardKeptCopy(slug: string): Promise<void> {
  await fs.rm(keptBeside(await dataDirectory(slug)), { recursive: true, force: true })
}

const psql = (slug: string, statement: string) =>
  run('docker', ['exec', `${slug}-db`, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', statement])

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function recovered(slug: string): Promise<void> {
  const deadline = Date.now() + 10 * 60_000
  while (Date.now() < deadline) {
    await pause(2000)
    const state = await run('docker', ['inspect', '-f', '{{.State.Running}} {{.RestartCount}}', `${slug}-db`])
    const [running, restarts] = state.stdout.trim().split(' ')
    if (running !== 'true' || Number(restarts) > 0) break
    if ((await psql(slug, 'select pg_is_in_recovery()')).stdout.trim() === 'f') return
  }
  const log = await run('docker', ['logs', '--tail', '40', `${slug}-db`])
  const reason = `${log.stdout}\n${log.stderr}`.split('\n').filter((line) => /FATAL|PANIC/.test(line)).pop()
  throw new Error(reason?.replace(/^.*?(FATAL|PANIC):\s*/, '') ?? 'recovery did not finish in time')
}

export async function restoreTo(slug: string, target: Date): Promise<{ restoredTo: string }> {
  const at = target.getTime()
  if (!Number.isFinite(at)) throw new PitrError('Give a date and time')
  if (at > Date.now()) throw new PitrError('That moment has not happened yet')
  const plan = planRestore(await eras(slug), await vaultSnapshots(), at)
  if (!plan) throw new PitrError('No copy and log cover that moment', 409)

  const data = await dataDirectory(slug)
  const work = path.join(path.dirname(getBackupsBasePath()), 'pitr-work', slug)
  await fs.rm(work, { recursive: true, force: true })
  await fs.mkdir(work, { recursive: true, mode: 0o700 })
  restoring.add(slug)
  try {
    // Everything that can fail without touching the project comes first.
    const base = path.join(work, 'base.tar')
    // A snapshot taken while the database could not be copied does not hold it; the one before does.
    let held = false
    for (const copy of plan.copies) if ((held = await dumpBaseCopy(copy.id, slug, base))) break
    if (!held) throw new PitrError('No copy from before that moment holds this project', 409)
    if (plan.era.current) {
      // A commit after the target, so that recovery has something to stop at, and close the segment.
      await psql(slug, "select pg_logical_emit_message(true, 'smbt', 'restore')")
      await psql(slug, 'select pg_switch_wal()')
      await pause(3000)
    }

    const running = (await must(`${slug}: list`, 'docker', ['ps', '-q', '--filter', `label=com.docker.compose.project=${slug}`]))
      .split('\n')
      .filter(Boolean)
    await run('docker', ['rm', '-f', receiverName(slug)])
    await must(`${slug}: stop`, 'docker', ['stop', ...running])

    const kept = keptBeside(data)
    const owner = await fs.stat(data)
    try {
      await fs.rm(kept, { recursive: true, force: true })
      await fs.rename(data, kept)
      await fs.mkdir(data, { mode: 0o700 })
      await must(`${slug}: unpack`, 'tar', ['-C', data, '-xf', base])
      await fs.cp(plan.era.directory, path.join(data, 'wal_replay'), { recursive: true })
      await fs.writeFile(path.join(data, 'recovery.signal'), '')
      const settings = path.join(data, 'postgresql.auto.conf')
      const before = await fs.readFile(settings, 'utf8')
      await fs.writeFile(
        settings,
        `${before}\nrestore_command = 'cp /var/lib/postgresql/data/wal_replay/%f %p 2>/dev/null || cp /var/lib/postgresql/data/wal_replay/%f.partial %p'\n` +
          `recovery_target_time = '${recoveryTime(target)}'\nrecovery_target_action = 'promote'\nrecovery_target_timeline = 'current'\n`
      )
      await must(`${slug}: ownership`, 'chown', ['-R', `${owner.uid}:${owner.gid}`, data])
      await must(`${slug}: start the database`, 'docker', ['start', `${slug}-db`])
      await recovered(slug)
      await psql(slug, 'alter system reset restore_command')
      for (const name of ['recovery_target_time', 'recovery_target_action', 'recovery_target_timeline']) {
        await psql(slug, `alter system reset ${name}`)
      }
      await fs.rm(path.join(data, 'wal_replay'), { recursive: true, force: true })
    } catch (error) {
      // Back as it was.
      await run('docker', ['stop', `${slug}-db`])
      if (await fs.stat(kept).catch(() => null)) {
        await fs.rm(data, { recursive: true, force: true })
        await fs.rename(kept, data)
      }
      await run('docker', ['start', ...running])
      throw new PitrError(`The restore did not finish and the database is as it was: ${error instanceof Error ? error.message : error}`, 500)
    }

    // The log so far belongs to the database that was replaced.
    if ((await pitrProjects()).includes(slug)) {
      await endEra(slug)
      await setEraStart(slug, Date.now())
    }
    await must(`${slug}: start`, 'docker', ['start', ...running])
    return { restoredTo: target.toISOString() }
  } finally {
    restoring.delete(slug)
    await fs.rm(work, { recursive: true, force: true })
    if ((await pitrProjects()).includes(slug)) {
      await ensureReceiver(slug).catch((error) => console.error(`[pitr] ${slug}: ${error}`))
      void allSlugs().then(runVault).catch((error) => console.error(`[pitr] copy after restore failed: ${error}`))
    }
  }
}
