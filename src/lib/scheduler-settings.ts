import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { hasCronDatabase, withCronDatabase } from '@/lib/cron-database'
import { prisma } from '@/lib/db'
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

export async function readScheduler(projectId: string): Promise<{ enabled: boolean }> {
  return { enabled: (await load(projectId)).enabled }
}

/** Jobs already scheduled in the `postgres` database would silently stop running after the change. */
async function jobsElsewhere(slug: string): Promise<number> {
  const psql = (sql: string) =>
    promisify(execFile)('docker', ['exec', `${slug}-db`, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-Atc', sql], { timeout: 30_000 })
  if (!(await psql("select to_regclass('cron.job')")).stdout.trim()) return 0
  return Number((await psql('select count(*) from cron.job')).stdout.trim())
}

/** Turns scheduled jobs on for a project that was created without them. Restarts its database. */
export async function enableScheduler(projectId: string): Promise<{ enabled: boolean }> {
  const { slug, status, enabled } = await load(projectId)
  if (enabled) return { enabled }
  if (status === 'paused') throw new SchedulerError('Resume the project first')
  if ((await jobsElsewhere(slug)) > 0) {
    throw new SchedulerError('There are jobs scheduled in the postgres database that would stop. Move or remove them first.')
  }
  try {
    await applySettings(projectId, slug, {}, ['db'], withCronDatabase)
  } catch (error) {
    if (error instanceof SettingsRolledBack) throw new SchedulerError(error.message, 422)
    throw new SchedulerError(error instanceof Error ? error.message : String(error))
  }
  return { enabled: true }
}
