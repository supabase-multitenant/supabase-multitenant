import { withProjectLock } from '@/lib/project-lock'
import { randomBytes } from 'node:crypto'

import { OPAQUE_ENV, type OpaqueKind, enableKeyLines, newApiKeys, opaqueKey } from '@/lib/api-keys'
import { prisma } from '@/lib/db'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'
import { syncSharedGateway } from '@/lib/tenant-gateway-apply'
import { storageTarget } from '@/lib/tenant-storage'

export class ApiKeyError extends Error {
  constructor(
    message: string,
    readonly status = 409
  ) {
    super(message)
  }
}

/**
 * What a removed key is replaced with. Not empty: the gateway translates keys only while both are
 * set, so an empty one would switch the other off too. Nobody is ever shown this value.
 */
const REVOKED = 'revoked_'
const shown = (value: string | undefined) => (!value || value.startsWith(REVOKED) ? '' : value)

/** Waits until the gateway, which reloads a moment after its file changes, treats a key as expected. */
async function gatewayTakes(projectId: string, key: string, accepted: boolean) {
  const { apiUrl } = await storageTarget(projectId)
  for (let attempt = 0; attempt < 30; attempt++) {
    const status = await fetch(`${apiUrl}/auth/v1/settings`, { headers: { apikey: key }, redirect: 'manual' })
      .then((r) => r.status)
      .catch(() => 0)
    if (status === (accepted ? 200 : 401)) return
    await new Promise((done) => setTimeout(done, 1000))
  }
  throw new ApiKeyError('The keys are saved, but the gateway has not taken them up yet. Check the gateway.', 502)
}

/** Everything that verifies or hands out keys. */
const KEY_SERVICES = ['auth', 'rest', 'realtime', 'storage', 'functions', 'studio']
const OPAQUE_SERVICES = ['functions', 'studio']

async function load(projectId: string) {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true, status: true } })
  if (!project) throw new ApiKeyError('No such project', 404)
  const rows = await prisma.projectEnvVar.findMany({ where: { projectId } })
  return { ...project, env: Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, string> }
}

export interface ApiKeyState {
  /** Sessions are signed with the ES256 key and the JWKS endpoint publishes it. */
  signingKeys: boolean
  publishableKey: string
  secretKey: string
}

export async function readApiKeys(projectId: string, reveal = false): Promise<ApiKeyState> {
  const { env } = await load(projectId)
  const secret = shown(env.SUPABASE_SECRET_KEY)
  return {
    signingKeys: Boolean(env.JWT_KEYS),
    publishableKey: shown(env.SUPABASE_PUBLISHABLE_KEY),
    secretKey: reveal || !secret ? secret : `${secret.slice(0, 14)}…`,
  }
}

async function apply(projectId: string, entries: Record<string, string>, services: string[], editCompose: (c: string) => string) {
  const { slug, status } = await load(projectId)
  if (status === 'paused') throw new ApiKeyError('Resume the project first')
  try {
    await applySettings(projectId, slug, entries, services, editCompose)
  } catch (error) {
    if (error instanceof SettingsRolledBack) throw new ApiKeyError(error.message, 422)
    throw new ApiKeyError(error instanceof Error ? error.message : String(error))
  }
  // The gateway is what turns a new key into a signed one, so it must learn them too.
  await syncSharedGateway()
}

/** Gives a project the new keys. Sessions and legacy keys issued before keep working. */
async function enableApiKeysLocked(projectId: string): Promise<ApiKeyState> {
  const { env } = await load(projectId)
  if (env.JWT_KEYS) throw new ApiKeyError('This project already has signing keys')
  if (!env.JWT_SECRET) throw new ApiKeyError('This project has no JWT secret recorded')
  const keys = newApiKeys(env.JWT_SECRET)
  await apply(projectId, keys, KEY_SERVICES, enableKeyLines)
  await gatewayTakes(projectId, keys.SUPABASE_PUBLISHABLE_KEY, true)
  return readApiKeys(projectId)
}

/** Creates or replaces one of the two API keys; `remove` revokes it. Signing keys are untouched. */
async function setOpaqueKeyLocked(projectId: string, kind: OpaqueKind, remove = false): Promise<ApiKeyState> {
  const { env } = await load(projectId)
  if (!env.JWT_KEYS) throw new ApiKeyError('Turn the new keys on first')
  const next = remove ? `${REVOKED}${randomBytes(24).toString('hex')}` : opaqueKey(kind)
  await apply(projectId, { [OPAQUE_ENV[kind]]: next }, OPAQUE_SERVICES, (c) => c)
  const before = shown(env[OPAQUE_ENV[kind]])
  if (before) await gatewayTakes(projectId, before, false)
  if (!remove) await gatewayTakes(projectId, next, true)
  return readApiKeys(projectId)
}

export function enableApiKeys(...args: Parameters<typeof enableApiKeysLocked>): ReturnType<typeof enableApiKeysLocked> {
  return withProjectLock(args[0], () => enableApiKeysLocked(...args)) as ReturnType<typeof enableApiKeysLocked>
}

export function setOpaqueKey(...args: Parameters<typeof setOpaqueKeyLocked>): ReturnType<typeof setOpaqueKeyLocked> {
  return withProjectLock(args[0], () => setOpaqueKeyLocked(...args)) as ReturnType<typeof setOpaqueKeyLocked>
}
