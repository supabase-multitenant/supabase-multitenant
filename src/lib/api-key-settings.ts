import { OPAQUE_ENV, type OpaqueKind, enableKeyLines, newApiKeys, opaqueKey } from '@/lib/api-keys'
import { prisma } from '@/lib/db'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'
import { syncSharedGateway } from '@/lib/tenant-gateway-apply'

export class ApiKeyError extends Error {
  constructor(
    message: string,
    readonly status = 409
  ) {
    super(message)
  }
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
  const secret = env.SUPABASE_SECRET_KEY ?? ''
  return {
    signingKeys: Boolean(env.JWT_KEYS),
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY ?? '',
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
export async function enableApiKeys(projectId: string): Promise<ApiKeyState> {
  const { env } = await load(projectId)
  if (env.JWT_KEYS) throw new ApiKeyError('This project already has signing keys')
  if (!env.JWT_SECRET) throw new ApiKeyError('This project has no JWT secret recorded')
  await apply(projectId, newApiKeys(env.JWT_SECRET), KEY_SERVICES, enableKeyLines)
  return readApiKeys(projectId)
}

/** Creates or replaces one of the two API keys; `remove` revokes it. Signing keys are untouched. */
export async function setOpaqueKey(projectId: string, kind: OpaqueKind, remove = false): Promise<ApiKeyState> {
  const { env } = await load(projectId)
  if (!env.JWT_KEYS) throw new ApiKeyError('Turn the new keys on first')
  await apply(projectId, { [OPAQUE_ENV[kind]]: remove ? '' : opaqueKey(kind) }, OPAQUE_SERVICES, (c) => c)
  return readApiKeys(projectId)
}
