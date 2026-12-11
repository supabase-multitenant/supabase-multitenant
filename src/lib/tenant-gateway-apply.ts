/**
 * Applying the shared gateway: this is the half of `tenant-gateway.ts` that touches the machine.
 *
 * The gateway is ONE envoy process for every tenant. Adding a tenant means three things, and they
 * must happen together or a tenant ends up half-connected:
 *
 *   1. its network must be joined (so the gateway can reach its services, and the tenant can reach
 *      the gateway as `<slug>-gw`),
 *   2. the gateway's clusters + listeners must be rewritten to include every tenant,
 *   3. the gateway must reload, or it keeps serving the old topology.
 *
 * Regenerating the whole file from the database on every change is deliberate: the config is
 * derived, never hand-edited, so it cannot drift away from what the panel believes exists.
 */
import { exec } from 'child_process'
import net from 'node:net'
import { promises as fs } from 'fs'
import * as path from 'path'
import { promisify } from 'util'

import { prisma } from './db'
import { buildSharedGateway, type TenantGatewayInput } from './gateway'
import { getCoreBasePath } from './paths'
import {
  TENANT_LISTENER_PORT_BASE,
  apiHostFor,
  platformBaseDomain,
  slotFromEnv,
  tenantSlot,
} from './tenant-gateway'

const execAsync = promisify(exec)

/** The one envoy container every tenant shares. */
export const GATEWAY_CONTAINER = 'smbt-shared-gateway'

/** Where the gateway reads its config from (a host path; the panel has /data mounted). */
export const GATEWAY_CONFIG_DIR = '/data/shared/gateway/envoy'

/** The per-tenant listener blueprint shipped with the core stack. */
export function ldsTemplatePath(): string {
  return path.join(getCoreBasePath(), 'docker/volumes/api/envoy/lds.template.yaml')
}

export interface ProjectForGateway {
  slug: string
  /** The project row's stored env vars, keyed by name. */
  env: Record<string, string>
  /** The project's verified-free custom API domain, routed through the shared gateway (#152). */
  domain?: string | null
}

/**
 * Turn stored projects into gateway tenants.
 *
 * A project with no slot is *skipped and reported*, never defaulted: guessing a slot would put two
 * tenants on one listener, which reads as one tenant answering another's hostname.
 */
export function tenantInputsFromProjects(
  projects: ProjectForGateway[],
  baseDomain: string
): { tenants: TenantGatewayInput[]; skipped: string[] } {
  const tenants: TenantGatewayInput[] = []
  const skipped: string[] = []

  for (const project of projects) {
    const slot = slotFromEnv(project.env)
    if (slot === null) {
      skipped.push(project.slug)
      continue
    }
    const anonKey = project.env.ANON_KEY
    const serviceRoleKey = project.env.SERVICE_ROLE_KEY
    if (!anonKey || !serviceRoleKey) {
      skipped.push(project.slug)
      continue
    }

    const host = apiHostFor(project.slug, baseDomain)
    tenants.push({
      slug: project.slug,
      host,
      port: tenantSlot(slot).listenerPort,
      customDomains: project.domain ? [project.domain] : [],
      secrets: { anonKey, serviceRoleKey, publicUrl: `https://${host}` },
    })
  }

  return { tenants, skipped }
}

/** Every project the panel knows about, as `slug` + its stored env. */
export async function projectsForGateway(): Promise<ProjectForGateway[]> {
  const rows = await prisma.project.findMany({
    where: { status: { not: 'deleted' } },
    select: { slug: true, domain: true, envVars: { select: { key: true, value: true } } },
    orderBy: { createdAt: 'asc' },
  })

  return rows.map((row) => ({
    slug: row.slug,
    env: Object.fromEntries(row.envVars.map((v) => [v.key, v.value])),
    domain: row.domain,
  }))
}

/**
 * The command that joins the gateway to a tenant's network.
 *
 * Exported and tested because the argument order is not guessable and its failure is
 * silent-ish: `docker network connect [OPTIONS] NETWORK CONTAINER` — with the two
 * swapped docker reports "No such container: <slug>_default" and the tenant simply
 * never reaches the gateway. The four projects cut over by hand were connected with
 * the correct order by hand, which is exactly why the mistake survives review.
 */
export function gatewayConnectCommand(slug: string): string {
  return `docker network connect --alias ${tenantNetworkAlias(slug, 'gw')} ${tenantNetwork(slug)} ${GATEWAY_CONTAINER}`
}

/** `docker network disconnect [OPTIONS] NETWORK CONTAINER` — same order trap. */
export function gatewayDisconnectCommand(slug: string): string {
  return `docker network disconnect -f ${tenantNetwork(slug)} ${GATEWAY_CONTAINER}`
}

/** The compose network a project's containers live on (compose names it `<project>_default`). */
export function tenantNetwork(slug: string): string {
  return `${slug}_default`
}

/** Alias the gateway answers to inside a tenant network. */
export function tenantNetworkAlias(slug: string, service: string): string {
  return `${slug}-${service}`
}

/** Join the gateway to a tenant's compose network, as `<slug>-gw`, so both can reach each other. */
export async function connectTenantNetwork(slug: string): Promise<void> {
  try {
    await execAsync(gatewayConnectCommand(slug), { timeout: 30_000 })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // Already joined is the normal case on re-sync; anything else is worth knowing about.
    if (!/already exists/i.test(message)) {
      throw new Error(`Could not join ${GATEWAY_CONTAINER} to ${tenantNetwork(slug)}: ${message}`)
    }
  }
}

/**
 * Detach the gateway from a tenant's network — the delete path.
 *
 * The counterpart of `connectTenantNetwork`: leaving the alias attached after the
 * containers are gone leaves a dangling DNS entry, and the rewrite that follows would
 * still render a cluster for a tenant that no longer exists. Absent is a success here.
 */
export async function disconnectTenantNetwork(slug: string): Promise<void> {
  try {
    await execAsync(gatewayDisconnectCommand(slug), { timeout: 30_000 })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!/(not connected|not found|no such network|no such container)/i.test(message)) {
      throw new Error(`Could not detach ${GATEWAY_CONTAINER} from ${tenantNetwork(slug)}: ${message}`)
    }
  }
}

/** Rewrite the gateway's clusters and listeners from the database. */
export async function writeGatewayConfig(
  tenants: TenantGatewayInput[]
): Promise<Record<string, number>> {
  const template = await fs.readFile(ldsTemplatePath(), 'utf8')
  const { cds, lds, ports } = buildSharedGateway(tenants, template, {
    basePort: TENANT_LISTENER_PORT_BASE,
  })

  await fs.mkdir(GATEWAY_CONFIG_DIR, { recursive: true })
  // Written to a temp file and renamed: Envoy's filesystem subscription watches the directory, and
  // a rename is the event it reliably re-reads on. In-place truncate-and-write can be observed
  // half-way through, which would be a config the subscription NACKs.
  await writeConfigFile(path.join(GATEWAY_CONFIG_DIR, 'cds.yaml'), cds)
  await writeConfigFile(path.join(GATEWAY_CONFIG_DIR, 'lds.yaml'), lds)

  return ports
}

/**
 * Wait until the gateway is actually listening on these published ports.
 *
 * A watched reload is asynchronous: the files are renamed and Envoy picks them up a moment later.
 * Returning from a sync before the listeners exist made the caller race the reload. Best-effort by
 * design — a timeout is logged, not thrown, because a slow reload is not a failed sync.
 */
export async function waitForGatewayPorts(
  ports: number[],
  timeoutMs = 15000,
  host = '10.0.2.1'
): Promise<number[]> {
  const deadline = Date.now() + timeoutMs
  let pending = [...new Set(ports)]

  const connects = (port: number) =>
    new Promise<boolean>((resolve) => {
      const socket = net.connect({ host, port, timeout: 1000 })
      const done = (ok: boolean) => {
        socket.destroy()
        resolve(ok)
      }
      socket.once('connect', () => done(true))
      socket.once('timeout', () => done(false))
      socket.once('error', () => done(false))
    })

  while (pending.length > 0 && Date.now() < deadline) {
    const still: number[] = []
    for (const port of pending) {
      if (!(await connects(port))) still.push(port)
    }
    pending = still
    if (pending.length > 0) await new Promise((resolve) => setTimeout(resolve, 250))
  }

  return pending
}

/** Replace a gateway config file atomically, readable by the gateway container. */
async function writeConfigFile(file: string, content: string): Promise<void> {
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, content, { mode: 0o644 })
  await fs.chmod(tmp, 0o644)
  await fs.rename(tmp, file)
}

/**
 * The bootstrap Envoy starts with. Kept in code so a host that predates this file (or lost it)
 * gets the same watched configuration as a fresh install.
 */
export function gatewayBootstrapConfig(): string {
  return `# Auto-generated by the panel. Watched paths: envoy re-reads cds/lds when they change,
# so a sync no longer restarts the process and no tenant sees a 502 (#153 follow-up).
dynamic_resources:
  cds_config:
    path_config_source:
      path: /etc/envoy/cds.yaml
      watched_directory: { path: /etc/envoy }
    resource_api_version: V3
  lds_config:
    path_config_source:
      path: /etc/envoy/lds.yaml
      watched_directory: { path: /etc/envoy }
    resource_api_version: V3
node: { cluster: smbt_shared, id: smbt_shared_node }
admin:
  address:
    socket_address: { address: 0.0.0.0, port_value: 9901 }
`
}

/** Ensure the bootstrap watches the config directory. Returns true when the file changed. */
export async function ensureGatewayBootstrap(): Promise<boolean> {
  const file = path.join(GATEWAY_CONFIG_DIR, 'envoy.yaml')
  const wanted = gatewayBootstrapConfig()
  let current = ''
  try {
    current = await fs.readFile(file, 'utf8')
  } catch {
    current = ''
  }
  if (current === wanted) return false
  await fs.mkdir(GATEWAY_CONFIG_DIR, { recursive: true })
  await writeConfigFile(file, wanted)
  return true
}

/**
 * Make the gateway re-read its config.
 *
 * With the watched bootstrap this is a no-op: `writeGatewayConfig` has already renamed the files,
 * and Envoy reloads them without dropping listeners. The one exception is upgrading the bootstrap
 * itself — that file is read only at startup, so a changed bootstrap still costs one restart, and
 * only once.
 */
export async function reloadGateway(): Promise<void> {
  if (await ensureGatewayBootstrap()) {
    await execAsync(`docker restart ${GATEWAY_CONTAINER}`, { timeout: 60_000 })
  }
}

/**
 * Bring the gateway in line with the database: join, rewrite, reload.
 *
 * Returns the ports each tenant ended up on, plus the projects that could not be included — the
 * caller reports those rather than silently dropping a tenant.
 *
 * One tenant's join failing must never block every OTHER tenant from getting a working route.
 * Before this, a single `docker network connect` failure — a ghost project row with no running
 * container (#161), or an ordinary race with a concurrent delete tearing down a network mid-sync —
 * threw out of the loop before `writeGatewayConfig`/`reloadGateway` ever ran, so NO tenant's config
 * was rewritten: a brand-new project could deploy successfully and still 502 forever, because the
 * sync its own creation triggered died partway through on an unrelated tenant. Found live by the
 * trial-move dry run (2026-12-02): creating and deleting scratch projects back to back raced with
 * exactly this.
 */
export async function syncSharedGateway(): Promise<{
  tenants: number
  ports: Record<string, number>
  skipped: string[]
}> {
  const baseDomain = platformBaseDomain(process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)
  if (!baseDomain) {
    throw new Error('Cannot build tenant hostnames: AUTH_URL is not set')
  }

  const { tenants, skipped: unresolved } = tenantInputsFromProjects(await projectsForGateway(), baseDomain)

  if (tenants.length === 0) {
    // An empty tenant list would produce a gateway that answers nothing at all; leave the last
    // good config in place and let the caller surface the skipped list.
    return { tenants: 0, ports: {}, skipped: unresolved }
  }

  const joined: TenantGatewayInput[] = []
  const joinFailed: string[] = []
  for (const tenant of tenants) {
    try {
      await connectTenantNetwork(tenant.slug)
      joined.push(tenant)
    } catch (error) {
      joinFailed.push(tenant.slug)
      console.error(
        `Gateway sync: ${tenant.slug} could not join the network (stack not up, or a race with a ` +
          `concurrent delete) — leaving it out of this config instead of aborting for everyone: ` +
          `${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  const skipped = [...unresolved, ...joinFailed]

  if (joined.length === 0) {
    // Nothing joined: writing an empty gateway would be worse than the config already in place.
    return { tenants: 0, ports: {}, skipped }
  }

  const ports = await writeGatewayConfig(joined)
  await reloadGateway()
  const notListening = await waitForGatewayPorts(Object.values(ports))
  if (notListening.length > 0) {
    console.error(`Gateway sync: listeners not ready after 15s on ports ${notListening.join(', ')}`)
  }

  return { tenants: joined.length, ports, skipped }
}
