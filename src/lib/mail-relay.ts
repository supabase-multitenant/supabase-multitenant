/**
 * The panel's side of the platform mail relay (scripts/mail-relay.mjs): the rules it runs by, its
 * container, and its place on each project's network. The platform's mail password stays with the
 * panel and the relay; a project holds only a password of its own.
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { prisma } from './db'
import { getBackupsBasePath } from './paths'
import { platformMailAddresses } from './platform-mail-addresses'
import { PLATFORM_MAILS_PER_HOUR, PLATFORM_MAIL_KEY, platformSmtpEnv, usesRelay, RELAY_HOST } from './platform-smtp'
import { must, run } from './shell'
import { tenantNetwork } from './tenant-gateway-apply'

export const RELAY_CONTAINER = 'smbt-mail-relay'
const configDirectory = () => path.join(path.dirname(getBackupsBasePath()), 'shared', 'mail-relay')

export interface RelayProject {
  password: string
  recipients: string[] | '*'
  perHour: number
}

/** What a project may do through the relay, from the panel's own record of it; null is nothing. */
export function relayEntry(env: Record<string, string>, members: string[]): RelayProject | null {
  const mark = env[PLATFORM_MAIL_KEY]
  if (!mark || !usesRelay(env) || !env.SMTP_PASS) return null
  // `all` marks a project that used the platform's account before the limit existed.
  if (mark === 'all') return { password: env.SMTP_PASS, recipients: '*', perHour: 0 }
  return { password: env.SMTP_PASS, recipients: members, perHour: Number(PLATFORM_MAILS_PER_HOUR) }
}

async function ensureContainer(directory: string): Promise<void> {
  const image = await must('panel image', 'docker', ['inspect', '-f', '{{.Image}}', os.hostname()])
  const current = await run('docker', ['inspect', '-f', '{{.State.Running}} {{.Image}}', RELAY_CONTAINER])
  if (current.stdout.trim() === `true ${image.trim()}`) return
  await run('docker', ['rm', '-f', RELAY_CONTAINER])
  await must('mail relay', 'docker', [
    'run', '-d', '--name', RELAY_CONTAINER, '--restart', 'unless-stopped', '--no-healthcheck',
    '--cpus', '0.5', '--memory', '128m', '--label', 'smbt.mailrelay=1',
    '-v', `${directory}:/etc/relay:ro`, '--user', '0', '--entrypoint', 'node', image.trim(), '/app/mail-relay/relay.mjs',
  ])
}

async function sync(): Promise<void> {
  const platform = platformSmtpEnv()
  if (!platform) return
  const projects = await prisma.project.findMany({
    select: { slug: true, organizationId: true, ownerId: true, envVars: true },
  })
  const entries: Record<string, RelayProject> = {}
  for (const project of projects) {
    const env = Object.fromEntries(project.envVars.map((row) => [row.key, row.value]))
    if (!env[PLATFORM_MAIL_KEY]) continue
    const entry = relayEntry(env, await platformMailAddresses(project.organizationId, project.ownerId))
    if (entry) entries[project.slug] = entry
  }

  const directory = configDirectory()
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  const file = path.join(directory, 'config.json')
  const upstream = {
    host: platform.SMTP_HOST,
    port: platform.SMTP_PORT,
    user: platform.SMTP_USER,
    pass: platform.SMTP_PASS,
    from: platform.SMTP_ADMIN_EMAIL,
  }
  await fs.writeFile(`${file}.new`, JSON.stringify({ upstream, projects: entries }), { mode: 0o600 })
  await fs.rename(`${file}.new`, file)
  if (Object.keys(entries).length === 0) return

  await ensureContainer(directory)
  for (const slug of Object.keys(entries)) {
    // Fails when it is already there, or when the project has no network yet; both are fine.
    await run('docker', ['network', 'connect', '--alias', RELAY_HOST, tenantNetwork(slug), RELAY_CONTAINER])
  }
}

let queue: Promise<void> = Promise.resolve()

/** Bring the relay up to date. Never throws: a project works without its mail. */
export function syncMailRelay(): Promise<void> {
  queue = queue.then(sync).catch((error) => console.error('The mail relay was not updated:', error))
  return queue
}

/** Before a project's network is removed. */
export async function leaveMailRelay(slug: string): Promise<void> {
  await run('docker', ['network', 'disconnect', '-f', tenantNetwork(slug), RELAY_CONTAINER])
}
