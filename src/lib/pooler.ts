/**
 * One shared connection pooler (Supavisor) for direct database access, with user names like
 * `postgres.<project>` as on Supabase Cloud. Published on the host's loopback address only.
 *
 * The pooler never joins a project's network: it holds the way into every project's database and
 * has internal ports besides the client ones, so tenant code must not be able to reach it. Each project instead gets a
 * relay that listens only on the pooler's private network and forwards to that project's database.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { prisma } from './db'
import { runWithStdin } from './exec-stdin'
import { getBackupsBasePath } from './paths'
import { must, run } from './shell'

export const POOLER_NETWORK = 'smbt-pooler'
export const POOLER = 'smbt-pooler'
export const POOLER_META = 'smbt-pooler-meta'
export const relayName = (slug: string) => `smbt-relay-${slug}`

const POOLER_IMAGE = 'supabase/supavisor:2.9.12'
const META_IMAGE = 'postgres:17-alpine'
const RELAY_IMAGE = 'alpine/socat:latest'
const RELAY_PORT = 5432
const POOL_SIZE = 15
/** A project's database takes 100 connections; the platform's own services need the rest. */
export const POOL_SIZE_LIMIT = 70
const POOL_SIZE_KEY = 'POOLER_POOL_SIZE'

export function validPoolSize(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= POOL_SIZE_LIMIT
}

async function poolSizeOf(slug: string): Promise<number> {
  const row = await prisma.projectEnvVar.findFirst({ where: { key: POOL_SIZE_KEY, project: { slug } } })
  const value = Number(row?.value)
  return validPoolSize(value) ? value : POOL_SIZE
}

/** Server connections the pooler keeps for one project, and so its limit of session-mode clients. */
export async function setPoolSize(slug: string, size: number): Promise<void> {
  if (!validPoolSize(size)) throw new Error(`Pool size must be 1 to ${POOL_SIZE_LIMIT}`)
  const { id } = await prisma.project.findUniqueOrThrow({ where: { slug }, select: { id: true } })
  await prisma.projectEnvVar.upsert({
    where: { projectId_key: { projectId: id, key: POOL_SIZE_KEY } },
    create: { projectId: id, key: POOL_SIZE_KEY, value: String(size) },
    update: { value: String(size) },
  })
  if (!(await poolerEnabled())) return
  await addToPooler(slug)
  // Pools that already exist keep their old size until they are dropped. Open clients reconnect.
  await api('GET', `${slug}/terminate`)
}
const MAX_CLIENTS = 200

export const sessionPort = () => Number(process.env.POOLER_SESSION_PORT || 15432)
export const transactionPort = () => Number(process.env.POOLER_TRANSACTION_PORT || 16543)

const dataDir = () => path.join(path.dirname(getBackupsBasePath()), 'shared', 'pooler')
// Beside the owner-only directory, so the alert checks on the host can see it.
const settingFile = () => `${dataDir()}.json`

/** The certificate clients check the pooler against. Public by nature; the key is not read here. */
export const poolerCertificate = () => fs.readFile(path.join(dataDir(), 'tls', 'tls.crt'), 'utf8').catch(() => null)

export async function poolerEnabled(): Promise<boolean> {
  return fs.readFile(settingFile(), 'utf8').then((t) => JSON.parse(t) === true, () => false)
}

interface Secrets {
  META_PW: string
  SECRET_KEY_BASE: string
  VAULT_ENC_KEY: string
  API_JWT_SECRET: string
  METRICS_JWT_SECRET: string
  RELEASE_COOKIE: string
}

async function secrets(): Promise<Secrets> {
  await fs.mkdir(dataDir(), { recursive: true, mode: 0o700 })
  const file = path.join(dataDir(), 'secrets.json')
  const hex = (n: number) => randomBytes(n).toString('hex')
  const stored = await fs.readFile(file, 'utf8').then(
    (text) => JSON.parse(text) as Partial<Secrets>,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return {} as Partial<Secrets>
    }
  )
  // Filled in key by key, so a secret added in a later release reaches an existing installation.
  const complete: Secrets = {
    META_PW: stored.META_PW ?? hex(16),
    SECRET_KEY_BASE: stored.SECRET_KEY_BASE ?? hex(32),
    VAULT_ENC_KEY: stored.VAULT_ENC_KEY ?? hex(16),
    API_JWT_SECRET: stored.API_JWT_SECRET ?? hex(32),
    METRICS_JWT_SECRET: stored.METRICS_JWT_SECRET ?? hex(32),
    RELEASE_COOKIE: stored.RELEASE_COOKIE ?? hex(32),
  }
  if (Object.keys(stored).length !== Object.keys(complete).length) {
    await fs.writeFile(file, JSON.stringify(complete), { mode: 0o600 })
  }
  return complete
}

async function envFile(name: string, env: Record<string, string>): Promise<string> {
  const file = path.join(dataDir(), name)
  await fs.writeFile(file, Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join(''), { mode: 0o600 })
  return file
}

const state = async (name: string) => (await run('docker', ['inspect', '-f', '{{.State.Status}}', name])).stdout.trim()

async function waitFor(what: string, args: string[]): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if ((await run('docker', args)).code === 0) return
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error(`${what} did not become ready`)
}

/** Start whatever part of the pooler is not running. */
export async function ensurePooler(): Promise<void> {
  const s = await secrets()
  if ((await run('docker', ['network', 'inspect', POOLER_NETWORK])).code !== 0) {
    await must('pooler network', 'docker', ['network', 'create', POOLER_NETWORK])
  }
  if ((await state(POOLER_META)) !== 'running') {
    await run('docker', ['rm', '-f', POOLER_META])
    await must('pooler store', 'docker', [
      'run', '-d', '--name', POOLER_META, '--restart', 'unless-stopped', '--network', POOLER_NETWORK,
      '--memory', '256m', '--cpus', '0.5', '-v', `${POOLER_META}:/var/lib/postgresql/data`,
      '--env-file', await envFile('meta.env', { POSTGRES_PASSWORD: s.META_PW }), META_IMAGE,
    ])
  }
  await waitFor('pooler store', ['exec', POOLER_META, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'])
  await must('pooler schema', 'docker', ['exec', POOLER_META, 'psql', '-U', 'postgres', '-qc', 'create schema if not exists _supavisor'])

  if ((await state(POOLER)) !== 'running') {
    const tls = path.join(dataDir(), 'tls')
    await fs.mkdir(tls, { recursive: true })
    if (!(await fs.stat(path.join(tls, 'tls.crt')).catch(() => null))) {
      await must('pooler certificate', 'docker', [
        'run', '--rm', '-v', `${tls}:/out`, '--entrypoint', 'openssl', POOLER_IMAGE,
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=localhost',
        '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', '/out/tls.key', '-out', '/out/tls.crt',
      ])
    }
    const env = await envFile('pooler.env', {
      PORT: '4000',
      PROXY_PORT_SESSION: '5432',
      PROXY_PORT_TRANSACTION: '6543',
      DATABASE_URL: `ecto://postgres:${s.META_PW}@${POOLER_META}:5432/postgres`,
      SECRET_KEY_BASE: s.SECRET_KEY_BASE,
      VAULT_ENC_KEY: s.VAULT_ENC_KEY,
      API_JWT_SECRET: s.API_JWT_SECRET,
      METRICS_JWT_SECRET: s.METRICS_JWT_SECRET,
      REGION: 'local',
      RELEASE_DISTRIBUTION: 'none',
      RELEASE_COOKIE: s.RELEASE_COOKIE,
      GLOBAL_DOWNSTREAM_CERT_PATH: '/etc/pooler/tls/tls.crt',
      GLOBAL_DOWNSTREAM_KEY_PATH: '/etc/pooler/tls/tls.key',
    })
    await run('docker', ['rm', '-f', POOLER])
    await must('pooler', 'docker', [
      'run', '-d', '--name', POOLER, '--restart', 'unless-stopped', '--network', POOLER_NETWORK,
      '--memory', '512m', '--cpus', '1',
      '-p', `127.0.0.1:${sessionPort()}:5432`, '-p', `127.0.0.1:${transactionPort()}:6543`,
      '--env-file', env, '-v', `${tls}:/etc/pooler/tls:ro`,
      POOLER_IMAGE, '/bin/sh', '-c', '/app/bin/migrate && /app/bin/server',
    ])
  }
  await waitFor('pooler', ['exec', POOLER, 'curl', '-sf', '-o', '/dev/null', 'http://127.0.0.1:4000/api/health'])
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url')

export function adminToken(secret: string, now = Math.floor(Date.now() / 1000)): string {
  const body = `${base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64url(
    JSON.stringify({ role: 'anon', iat: now, exp: now + 120 })
  )}`
  return `${body}.${base64url(createHmac('sha256', secret).update(body).digest())}`
}

/** The pooler's admin API, called inside its container. Token and body go over stdin, not argv. */
async function api(method: 'PUT' | 'DELETE' | 'GET', slug: string, body?: unknown): Promise<void> {
  const config = [
    `url = "http://127.0.0.1:4000/api/tenants/${slug}"`,
    `request = "${method}"`,
    `header = "authorization: Bearer ${adminToken((await secrets()).API_JWT_SECRET)}"`,
    'header = "content-type: application/json"',
    ...(body ? [`data = ${JSON.stringify(JSON.stringify(body))}`] : []),
  ].join('\n')
  const result = await runWithStdin('docker', ['exec', '-i', POOLER, 'curl', '-sS', '-f', '-o', '/dev/null', '-K', '-'], config)
  if (result.code !== 0) throw new Error(`pooler ${method} ${slug}: ${result.stderr.slice(-300)}`)
}

/** Register (or bring up to date) one project: its relay and its entry in the pooler. */
export async function addToPooler(slug: string): Promise<void> {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`Not a project name: ${slug}`)
  const db = `${slug}-db`
  if ((await state(db)) !== 'running') return
  const inDb = (args: string[]) => must(`${slug}: database`, 'docker', ['exec', db, ...args]).then((t) => t.trim())
  const [password, database, port] = [await inDb(['printenv', 'POSTGRES_PASSWORD']), await inDb(['printenv', 'PGDATABASE']), await inDb(['printenv', 'PGPORT'])]
  const poolSize = await poolSizeOf(slug)
  const version = await inDb(['psql', '-U', 'supabase_admin', '-d', 'postgres', '-Atc', 'show server_version'])

  const relay = relayName(slug)
  if ((await state(relay)) !== 'running') {
    await run('docker', ['rm', '-f', relay])
    // Listen on the one address that leads to the pooler, so the project's own containers cannot
    // use the relay. If the pooler is not up yet the relay exits and Docker starts it again.
    const listen =
      `ip=$(ip route get $(getent hosts ${POOLER} | cut -d' ' -f1) | sed -n 's/.* src \\([0-9.]*\\).*/\\1/p'); ` +
      `[ -n "$ip" ] && exec socat TCP-LISTEN:${RELAY_PORT},bind=$ip,fork,reuseaddr TCP:${db}:${port}`
    await must(`${slug}: relay`, 'docker', [
      'create', '--name', relay, '--restart', 'unless-stopped', '--network', POOLER_NETWORK,
      '--memory', '64m', '--cpus', '0.5', '--label', `smbt.relay=${slug}`, '--entrypoint', 'sh', RELAY_IMAGE, '-c', listen,
    ])
    await must(`${slug}: relay network`, 'docker', ['network', 'connect', `${slug}_default`, relay])
    await must(`${slug}: relay start`, 'docker', ['start', relay])
    await new Promise((resolve) => setTimeout(resolve, 2000))
    if ((await state(relay)) !== 'running') throw new Error(`${slug}: the relay did not stay up`)
  }
  await api('PUT', slug, {
    tenant: {
      db_host: relay,
      db_port: RELAY_PORT,
      db_database: database,
      require_user: false,
      auth_query: 'SELECT * FROM pgbouncer.get_auth($1)',
      enforce_ssl: true,
      default_max_clients: MAX_CLIENTS,
      default_pool_size: poolSize,
      default_parameter_status: { server_version: version },
      users: [{ db_user: 'pgbouncer', db_password: password, mode_type: 'transaction', pool_size: poolSize, is_manager: true }],
    },
  })
}

/** Must run before a project's containers and network are removed. */
export async function removeFromPooler(slug: string): Promise<void> {
  if ((await state(POOLER)) === 'running') await api('DELETE', slug).catch((error) => console.warn(error.message))
  await run('docker', ['rm', '-f', relayName(slug)])
}

export async function enablePooler(): Promise<{ added: string[]; failed: string[] }> {
  await ensurePooler()
  await fs.writeFile(settingFile(), 'true')
  const projects = await prisma.project.findMany({ where: { status: 'active' }, select: { slug: true } })
  const added: string[] = []
  const failed: string[] = []
  for (const { slug } of projects) {
    try {
      await addToPooler(slug)
      added.push(slug)
    } catch (error) {
      console.error(`pooler: could not add ${slug}:`, error)
      failed.push(slug)
    }
  }
  return { added, failed }
}

/** Remove the pooler and its relays. Its store volume and secrets stay for the next time. */
export async function disablePooler(): Promise<void> {
  await fs.rm(settingFile(), { force: true })
  const relays = await run('docker', ['ps', '-a', '--format', '{{.Names}}', '--filter', 'label=smbt.relay'])
  for (const name of relays.stdout.split('\n').filter(Boolean)) await run('docker', ['rm', '-f', name])
  await run('docker', ['rm', '-f', POOLER, POOLER_META])
  await run('docker', ['network', 'rm', POOLER_NETWORK])
}
