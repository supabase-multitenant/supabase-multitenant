import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { hasCronDatabase, withCronDatabase } from '@/lib/cron-database'
import { prisma } from '@/lib/db'
import { withProjectLock } from '@/lib/project-lock'
import { getProjectsBasePath } from '@/lib/paths'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'

export class SchedulerError extends Error {
  constructor(
    message: string,
    readonly status = 409
  ) {
    super(message)
  }
}

async function load(projectId: string) {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true, status: true } })
  if (!project) throw new SchedulerError('No such project', 404)
  const compose = await fs.readFile(path.join(getProjectsBasePath(), project.slug, 'docker', 'docker-compose.yml'), 'utf8')
  return { ...project, enabled: hasCronDatabase(compose) }
}

/** `waiting`: calls the application queued that were never sent; turning on would send them all. */
export async function readScheduler(projectId: string): Promise<{ enabled: boolean; waiting: number }> {
  const { slug, status, enabled } = await load(projectId)
  return { enabled, waiting: enabled || status === 'paused' ? 0 : await waitingRequests(slug) }
}

const psql = async (slug: string, database: string, sql: string) =>
  (
    await promisify(execFile)('docker', ['exec', `${slug}-db`, 'psql', '-U', 'supabase_admin', '-d', database, '-v', 'ON_ERROR_STOP=1', '-Atc', sql], {
      timeout: 30_000,
    })
  ).stdout.trim()

async function count(slug: string, database: string, table: string): Promise<number> {
  if (!(await psql(slug, database, `select to_regclass('${table}')`))) return 0
  return Number(await psql(slug, database, `select count(*) from ${table}`))
}

const waitingRequests = (slug: string) => count(slug, 'supabase_multitenant', 'net.http_request_queue')

/**
 * Turns scheduled jobs on for a project that was created without them. Restarts its database.
 * Calls still waiting from before may be weeks old (mail, payments), so they are dropped unless
 * sending them is asked for.
 */
async function enableSchedulerLocked(
  projectId: string,
  { sendQueued = false }: { sendQueued?: boolean } = {}
): Promise<{ enabled: boolean; dropped: number; sent: number }> {
  const { slug, status, enabled } = await load(projectId)
  if (enabled) return { enabled, dropped: 0, sent: 0 }
  if (status === 'paused') throw new SchedulerError('Resume the project first')
  // Jobs already scheduled in the `postgres` database would silently stop running after the change.
  if ((await count(slug, 'postgres', 'cron.job')) > 0) {
    throw new SchedulerError('There are jobs scheduled in the postgres database that would stop. Move or remove them first.')
  }
  const waiting = await waitingRequests(slug)
  if (waiting > 0 && !sendQueued) await psql(slug, 'supabase_multitenant', 'delete from net.http_request_queue')
  try {
    await applySettings(projectId, slug, {}, ['db'], withCronDatabase)
  } catch (error) {
    if (error instanceof SettingsRolledBack) throw new SchedulerError(error.message, 422)
    throw new SchedulerError(error instanceof Error ? error.message : String(error))
  }
  return { enabled: true, dropped: sendQueued ? 0 : waiting, sent: sendQueued ? waiting : 0 }
}

export function enableScheduler(...args: Parameters<typeof enableSchedulerLocked>): ReturnType<typeof enableSchedulerLocked> {
  return withProjectLock(args[0], () => enableSchedulerLocked(...args))
}
