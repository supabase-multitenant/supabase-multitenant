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
import http from 'node:http'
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
import { projectDomainOf } from './project-domain'

const execAsync = promisify(exec)

/** The one envoy container every tenant shares. */
export const GATEWAY_CONTAINER = 'smbt-shared-gateway'

/** Where the gateway reads its config from (a host path; the panel has /data mounted). */
export const GATEWAY_CONFIG_DIR = '/data/shared/gateway/envoy'

/**
 * The directory Envoy's unix admin socket lives in (host path; the panel has /data mounted).
 *
 * Envoy's entrypoint drops root to uid/gid 101 before it binds the socket, so this directory must
 * exist and belong to 101 with mode 0700. A gateway recreated without it, or with a root-owned
 * directory, crash-loops with "cannot bind '/run/envoy-admin/admin.sock'" and every tenant 502s —
 * which is exactly what happened when the pipe bootstrap shipped before the mount (#165).
 */
export const GATEWAY_ADMIN_DIR = '/data/shared/gateway/admin'
export const GATEWAY_ADMIN_UID = 101
export const GATEWAY_ADMIN_GID = 101

async function ensureGatewayAdminDir(): Promise<void> {
  await fs.mkdir(GATEWAY_ADMIN_DIR, { recursive: true, mode: 0o700 })
  await fs.chmod(GATEWAY_ADMIN_DIR, 0o700)
  await fs.chown(GATEWAY_ADMIN_DIR, GATEWAY_ADMIN_UID, GATEWAY_ADMIN_GID)
}

/**
 * Does the running gateway mount the admin directory?
 *
 * Pure so the refusal can be tested: `docker inspect --format '{{json .Mounts}}'` output in, yes or
 * no out. The bootstrap is read only at gateway start, so writing a pipe admin into a container
 * that lacks the mount does not "fail to upgrade" — it takes the gateway down.
 */
export function adminMountReady(mountsJson: string): boolean {
  try {
    const mounts = JSON.parse(mountsJson) as Array<{ Destination?: string }>
    return mounts.some((mount) => mount.Destination === '/run/envoy-admin')
  } catch {
    return false
  }
}

async function gatewayHasAdminMount(): Promise<boolean> {
  try {
    const { stdout } = await execAsync(
      `docker inspect ${GATEWAY_CONTAINER} --format '{{json .Mounts}}'`,
      { timeout: 10_000 }
    )
    return adminMountReady(stdout)
  } catch {
    return false
  }
}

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

    const host = apiHostFor(project.slug, projectDomainOf(project.env, baseDomain))
    tenants.push({
      slug: project.slug,
      host,
      port: tenantSlot(slot).listenerPort,
      customDomains: project.domain ? [project.domain] : [],
      secrets: {
        anonKey,
        serviceRoleKey,
        publicUrl: `https://${host}`,
        publishableKey: project.env.SUPABASE_PUBLISHABLE_KEY,
        secretKey: project.env.SUPABASE_SECRET_KEY,
        anonKeyAsymmetric: project.env.ANON_KEY_ASYMMETRIC,
        serviceRoleKeyAsymmetric: project.env.SERVICE_ROLE_KEY_ASYMMETRIC,
      },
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

/**
 * Remove a deleted project's network. `compose down` cannot while the gateway is still attached, and
 * Docker has a limited number of them. A network that is still in use is left.
 */
export async function removeTenantNetwork(slug: string): Promise<void> {
  await execAsync(`docker network rm ${tenantNetwork(slug)}`, { timeout: 30_000 }).catch(() => {})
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

  // The order matters, and Envoy only tells us it worked through its admin API. A listener that
  // names a cluster the gateway does not have yet is rejected wholesale ("route: unknown cluster"),
  // which is how a brand-new tenant ended up with no route at all. So:
  //   1. publish clusters as a UNION of old and new, so neither the new listeners nor the old ones
  //      can reference anything missing;
  //   2. publish the new listeners and wait until Envoy reports them active;
  //   3. publish the final cluster set, dropping the ones only old listeners used.
  const cdsFile = path.join(GATEWAY_CONFIG_DIR, 'cds.yaml')
  const ldsFile = path.join(GATEWAY_CONFIG_DIR, 'lds.yaml')
  const previousCds = await readIfPresent(cdsFile)
  const union = unionClusterDocuments(previousCds, cds)

  await writeConfigFile(cdsFile, union)
  await waitForGatewayConfig({
    clusters: clusterNames(union),
    listeners: [],
  })

  await writeConfigFile(ldsFile, lds)
  await waitForGatewayConfig({ clusters: [], listeners: listenerNames(lds) })

  await writeConfigFile(cdsFile, cds)
  await waitForGatewayConfig({ clusters: clusterNames(cds), listeners: [] })

  return ports
}

/** The admin unix socket as the PANEL sees it (both mount the same host directory). */
export const GATEWAY_ADMIN_SOCKET =
  process.env.GATEWAY_ADMIN_SOCKET ?? '/data/shared/gateway/admin/admin.sock'

async function readIfPresent(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf8')
  } catch {
    return ''
  }
}

type ClusterBlock = { name: string; text: string }

/** Split a cluster document into its per-cluster blocks (the file is a `resources:` list). */
function parseClusterDocument(doc: string): { header: string; blocks: ClusterBlock[] } {
  const marker = "- '@type': type.googleapis.com/envoy.config.cluster.v3.Cluster"
  const lines = doc.split('\n')
  const header: string[] = []
  const blocks: ClusterBlock[] = []
  let current: string[] | null = null

  const flush = () => {
    if (!current) return
    const text = current.join('\n')
    const name = /^\s+name:\s+(\S+)$/m.exec(text)?.[1]
    if (name) blocks.push({ name, text })
    current = null
  }

  for (const line of lines) {
    if (line.trimStart().startsWith(marker)) {
      flush()
      current = [line]
    } else if (current) {
      current.push(line)
    } else {
      header.push(line)
    }
  }
  flush()

  return { header: header.join('\n').replace(/\n*$/, '\n'), blocks }
}

/**
 * New clusters plus every old cluster the new document dropped.
 *
 * Old-only clusters are harmless for one reload: nothing references them once the old listeners
 * are gone, and they disappear in the final write.
 */
export function unionClusterDocuments(previous: string, next: string): string {
  if (!previous.trim()) return next
  const before = parseClusterDocument(previous)
  const after = parseClusterDocument(next)
  const seen = new Set(after.blocks.map((block) => block.name))
  const carried = before.blocks.filter((block) => !seen.has(block.name))
  if (carried.length === 0) return next
  return `${after.header}${[...after.blocks, ...carried].map((block) => block.text).join('\n')}\n`
}

export function clusterNames(doc: string): string[] {
  return parseClusterDocument(doc).blocks.map((block) => block.name)
}

export function listenerNames(doc: string): string[] {
  return [...doc.matchAll(/^\s+name:\s+(supabase-\S+)$/gm)].map((match) => match[1])
}

type AdminConfig = { clusters: Set<string>; listeners: Set<string> }

/** GET a path from the gateway's admin API over its unix socket. */
export function gatewayAdminRequest(pathname: string, timeoutMs = 2000): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = http.get(
      { socketPath: GATEWAY_ADMIN_SOCKET, path: pathname, timeout: timeoutMs },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          if ((response.statusCode ?? 500) >= 400) {
            reject(new Error(`admin ${pathname} answered ${response.statusCode}`))
            return
          }
          resolve(Buffer.concat(chunks).toString('utf8'))
        })
      }
    )
    request.on('timeout', () => request.destroy(new Error('admin request timed out')))
    request.on('error', reject)
  })
}

interface AdminDump {
  configs?: Array<{
    dynamic_active_clusters?: Array<{ cluster?: { name?: string } }>
    dynamic_listeners?: Array<{ name?: string; active_state?: unknown; error_state?: unknown }>
  }>
}

/** What Envoy has in force, from its `/config_dump`. */
export function parseGatewayDump(body: string) {
  const dump = JSON.parse(body) as AdminDump
  const clusters = new Set<string>()
  const listeners = new Map<string, { config: string; rejected: boolean }>()
  for (const config of dump.configs ?? []) {
    for (const { cluster } of config.dynamic_active_clusters ?? []) if (cluster?.name) clusters.add(cluster.name)
    for (const listener of config.dynamic_listeners ?? []) {
      if (!listener.name || !listener.active_state) continue
      listeners.set(listener.name, { config: JSON.stringify(listener.active_state), rejected: Boolean(listener.error_state) })
    }
  }
  return { clusters, listeners }
}

async function readGatewayAdmin() {
  try {
    return parseGatewayDump(await gatewayAdminRequest('/config_dump'))
  } catch {
    return null
  }
}

/** Is the listener Envoy is running for this project the one that guards `Sb-Forwarded-For`? */
export async function gatewayGuardsForwardedAddress(slug: string, timeoutMs = 10_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  do {
    const listener = (await readGatewayAdmin())?.listeners.get(`supabase-${slug}`)
    if (listener && !listener.rejected && listener.config.includes('sb-forwarded-for')) return true
    await new Promise((resolve) => setTimeout(resolve, 300))
  } while (Date.now() < deadline)
  return false
}

/**
 * Wait until Envoy reports the named clusters and listeners. If the admin API is unreachable (a
 * host that has not published it), fall back to a short pause: the write still happened and the
 * next sync will confirm everything, but the caller is not blocked on a response that never comes.
 */
export async function waitForGatewayConfig(
  wanted: { clusters: string[]; listeners: string[] },
  timeoutMs = 10_000
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await readGatewayAdmin()
    if (!state) {
      await new Promise((resolve) => setTimeout(resolve, 300))
      return false
    }
    const missingClusters = wanted.clusters.filter((name) => !state.clusters.has(name))
    const missingListeners = wanted.listeners.filter((name) => !state.listeners.has(name))
    if (missingClusters.length === 0 && missingListeners.length === 0) return true
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  console.error(
    `Gateway sync: envoy did not acknowledge within ${timeoutMs}ms ` +
      `(clusters ${wanted.clusters.length}, listeners ${wanted.listeners.length})`
  )
  return false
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
# A unix socket, never a TCP address: the gateway is attached to every tenant network, so a TCP
# admin interface is reachable from tenant code, and /config_dump exposes every tenant's keys.
admin:
  address:
    pipe:
      path: /run/envoy-admin/admin.sock
      mode: 0600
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

  // Pre-flight, not a hope: the new bootstrap makes the admin API a socket under a mounted
  // directory. If the running container does not mount it, writing this file means crash-loop on
  // the next restart and a platform-wide 502, so refuse and say what to do instead.
  if (!(await gatewayHasAdminMount())) {
    console.error(
      `Gateway sync: refusing to write the socket-admin bootstrap — ${GATEWAY_CONTAINER} does not ` +
        `mount /run/envoy-admin. Recreate it with ` +
        `-v ${GATEWAY_ADMIN_DIR}:/run/envoy-admin (owner 101:101, mode 0700), then sync again.`
    )
    return false
  }

  await ensureGatewayAdminDir()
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
  const baseDomain = process.env.SMBT_PROJECT_DOMAIN?.trim() || platformBaseDomain(process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)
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
