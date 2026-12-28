import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

import { composeEnv } from './compose-env'
import { prisma } from './db'
import { getCoreBasePath, getProjectsBasePath } from './paths'
import { withResourceLimits } from './resource-limits'
import { parseCompose } from './slim-compose'
import { runVault } from './vault'
import { ensureReceiver, pitrProjects } from './wal'

const exec = promisify(execFile)
const HEALTH_TIMEOUT_MS = 240_000

export class UpgradeError extends Error {}

export interface ImageChange {
  service: string
  from: string
  to: string
}

const repository = (image: string) => image.slice(0, image.lastIndexOf(':'))
const majorVersion = (image: string) => image.slice(image.lastIndexOf(':') + 1).split('.')[0]

export function serviceImages(compose: string): Record<string, string> {
  const images: Record<string, string> = {}
  for (const { name, lines } of parseCompose(compose).services) {
    const found = lines.map((l) => /^\s+image:\s*(\S+)/.exec(l)?.[1]).find(Boolean)
    if (found) images[name] = found
  }
  return images
}

/**
 * The same compose with other image versions. Only the version may change, never where an image
 * comes from, and the database stays on its major version: moving that needs a dump and a reload,
 * and going back needs a restore.
 */
export function withImages(compose: string, wanted: Record<string, string>): { compose: string; changes: ImageChange[] } {
  const current = serviceImages(compose)
  const changes: ImageChange[] = []
  for (const [service, to] of Object.entries(wanted)) {
    const from = current[service]
    if (!from || from === to) continue
    if (!/^[A-Za-z0-9._/-]+:[A-Za-z0-9._-]+$/.test(to) || repository(to) !== repository(from)) {
      throw new UpgradeError(`${service}: only another version of ${repository(from)} is accepted`)
    }
    if (service === 'db' && majorVersion(from) !== majorVersion(to)) {
      throw new UpgradeError(`db: ${majorVersion(from)} to ${majorVersion(to)} is a major upgrade, which this does not do`)
    }
    changes.push({ service, from, to })
  }
  const parts = parseCompose(compose)
  const header = ' '.repeat(parts.serviceIndent)
  const blocks = parts.services.flatMap(({ name, lines }) => {
    const change = changes.find((c) => c.service === name)
    return [`${header}${name}:`, ...lines.map((l) => (change ? l.replace(/^(\s+image:\s*)\S+/, `$1${change.to}`) : l))]
  })
  return { compose: [...parts.before, ...blocks, ...parts.after].join('\n'), changes }
}

async function composeRun(dir: string, args: string[]): Promise<string> {
  const { stdout } = await exec('docker', ['compose', ...args], {
    cwd: dir,
    env: await composeEnv(dir),
    timeout: 600_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  return stdout
}

interface ContainerState {
  id: string
  service: string
  status: string
  health: string
  restarts: number
}

async function states(slug: string): Promise<ContainerState[]> {
  const list = await exec('docker', ['ps', '-aq', '--filter', `label=com.docker.compose.project=${slug}`])
  const ids = list.stdout.split('\n').filter(Boolean)
  if (ids.length === 0) return []
  const { stdout } = await exec('docker', [
    'inspect', '-f',
    '{{.Id}}|{{index .Config.Labels "com.docker.compose.service"}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}|{{.RestartCount}}',
    ...ids,
  ])
  return stdout.split('\n').filter(Boolean).map((line) => {
    const [id, service, status, health, restarts] = line.split('|')
    return { id, service, status, health, restarts: Number(restarts) }
  })
}

/** Which of `services` are not up and healthy, after waiting for them. */
async function waitHealthy(slug: string, services: string[]): Promise<string[]> {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS
  for (;;) {
    const now = await states(slug)
    const bad = services.filter((s) => {
      const c = now.find((x) => x.service === s)
      return !c || c.status !== 'running' || (c.health !== '' && c.health !== 'healthy') || c.restarts > 0
    })
    const hopeless = now.some((c) => bad.includes(c.service) && (c.health === 'unhealthy' || c.restarts >= 3))
    if (bad.length === 0 || hopeless || Date.now() > deadline) return bad
    await new Promise((resolve) => setTimeout(resolve, 3000))
  }
}

export interface UpgradeResult {
  ok: boolean
  changes: ImageChange[]
  limits: boolean
  rolledBack: boolean
  unhealthy: string[]
  snapshot?: string
}

let running = false

/**
 * Move one project to other image versions (by default the panel's core), with a fresh vault copy
 * first. If a service that was healthy is not healthy afterwards, the previous compose file is put
 * back. Data is not touched by going back; schema changes a newer service made stay in place.
 */
export async function upgradeProject(
  slug: string,
  options: { images?: Record<string, string>; limits?: boolean } = {}
): Promise<UpgradeResult> {
  if (running) throw new UpgradeError('Another upgrade is running')
  running = true
  try {
    const dir = path.join(getProjectsBasePath(), slug, 'docker')
    const file = path.join(dir, 'docker-compose.yml')
    const before = await fs.readFile(file, 'utf8')
    const target =
      options.images ??
      serviceImages(await fs.readFile(path.join(getCoreBasePath(), 'docker', 'docker-compose.yml'), 'utf8'))
    const swapped = withImages(before, target)
    const after = options.limits === false ? swapped.compose : withResourceLimits(swapped.compose)
    const limits = after !== swapped.compose
    if (after === before) return { ok: true, changes: [], limits: false, rolledBack: false, unhealthy: [] }

    const services = (await states(slug)).filter((c) => c.status === 'running').map((c) => c.service)
    if (!services.includes('db')) throw new UpgradeError('The project is not running')
    const sick = await waitHealthy(slug, services)
    if (sick.length > 0) throw new UpgradeError(`Not upgrading a project that is not healthy: ${sick.join(', ')}`)

    const copy = await runVault(await prisma.project.findMany({ select: { slug: true } }))
    if (copy.failed.some((f) => f.slug === slug)) throw new UpgradeError('The copy taken before upgrading failed')

    await fs.writeFile(`${file}.before-upgrade`, before)
    await fs.writeFile(file, after)
    let unhealthy: string[]
    try {
      await composeRun(dir, ['up', '-d', ...services])
      unhealthy = await waitHealthy(slug, services)
    } catch (error) {
      console.error(`upgrade ${slug}: could not start the new versions:`, error)
      unhealthy = services
    }

    let rolledBack = false
    if (unhealthy.length > 0) {
      await fs.writeFile(file, before)
      await composeRun(dir, ['up', '-d', ...services])
      const still = await waitHealthy(slug, services)
      rolledBack = still.length === 0
      if (!rolledBack) console.error(`upgrade ${slug}: still unhealthy after going back: ${still.join(', ')}`)
    }
    // A recreated database has lost its loopback rule and left the log receiver behind.
    if ((await pitrProjects()).includes(slug)) await ensureReceiver(slug)

    return { ok: unhealthy.length === 0, changes: swapped.changes, limits, rolledBack, unhealthy, snapshot: copy.snapshot }
  } finally {
    running = false
  }
}
