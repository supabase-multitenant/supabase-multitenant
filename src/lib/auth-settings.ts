import { prisma } from '@/lib/db'
import { AUTH_FIELDS, HOOKS, CALLER_ADDRESS_HEADER, RATE_LIMIT_HEADER, combinedError, fieldError, needsAddressHeader, wireAuthSettings } from '@/lib/auth-settings-fields'
import { PLATFORM_MAILS_PER_HOUR, PLATFORM_MAIL_KEY, platformSmtpEnv, usesPlatformSmtp } from '@/lib/platform-smtp'
import { withProjectLock } from '@/lib/project-lock'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'
import { gatewayGuardsForwardedAddress, syncSharedGateway } from '@/lib/tenant-gateway-apply'

export class AuthOptionsError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
  }
}

async function load(projectId: string) {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true, status: true, envVars: true } })
  if (!project) throw new AuthOptionsError('No such project', 404)
  return { ...project, env: Object.fromEntries(project.envVars.map((row) => [row.key, row.value])) }
}

/** Secrets are never sent back, only whether one is stored. */
export async function readAuthOptions(projectId: string) {
  const { env } = await load(projectId)
  return {
    values: Object.fromEntries(AUTH_FIELDS.map(({ key, type }) => [key, type === 'secret' ? '' : (env[key] ?? '')])),
    secretsSet: AUTH_FIELDS.filter(({ key, type }) => type === 'secret' && env[key]).map(({ key }) => key),
  }
}

/**
 * Saves the settings that were sent. A string sets one (empty: back to the default; an empty secret
 * keeps the stored one), null removes it.
 */
async function saveLocked(projectId: string, sent: unknown) {
  if (!sent || typeof sent !== 'object') throw new AuthOptionsError('Nothing to save')
  const { slug, status, env } = await load(projectId)
  if (status === 'paused') throw new AuthOptionsError('Resume the project first', 409)

  const changes: Record<string, string | null> = {}
  for (const [key, raw] of Object.entries(sent as Record<string, unknown>)) {
    if (raw !== null && typeof raw !== 'string') throw new AuthOptionsError(`${key}: text expected`)
    const value = raw?.trim() ?? ''
    const problem = fieldError(key, value)
    if (problem) throw new AuthOptionsError(problem)
    if (value === '' && raw !== null && AUTH_FIELDS.find((field) => field.key === key)?.type === 'secret') continue
    // The upstream compose file always reads its own names, so those are never removed.
    if (value === '' && !key.startsWith('GOTRUE_')) continue
    changes[key] = value === '' ? null : value
  }
  // A hook is on when it has an address.
  for (const [id] of HOOKS) {
    const uri = `GOTRUE_HOOK_${id}_URI`
    if (!(uri in changes)) continue
    changes[`GOTRUE_HOOK_${id}_ENABLED`] = changes[uri] ? 'true' : null
    if (!changes[uri]) changes[`GOTRUE_HOOK_${id}_SECRETS`] = null
  }
  if (Object.keys(changes).length === 0) return

  const after = { ...env }
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete after[key]
    else after[key] = value
  }
  const problem = combinedError(after)
  if (problem) throw new AuthOptionsError(problem)
  if (env[PLATFORM_MAIL_KEY] && 'GOTRUE_RATE_LIMIT_EMAIL_SENT' in changes && usesPlatformSmtp(env, platformSmtpEnv())) {
    throw new AuthOptionsError(`Through the platform's mail server it is ${PLATFORM_MAILS_PER_HOUR} mails an hour. Enter your own SMTP server to change that`, 409)
  }
  if (needsAddressHeader(changes) && !after[RATE_LIMIT_HEADER] && !(RATE_LIMIT_HEADER in changes)) {
    changes[RATE_LIMIT_HEADER] = CALLER_ADDRESS_HEADER
  }

  if (changes.GOTRUE_SECURITY_SB_FORWARDED_FOR_ENABLED === 'true') {
    if (!env.SUPABASE_SECRET_KEY) throw new AuthOptionsError('This needs the new API keys: it is honoured only with the secret key', 409)
    // The gateway must be dropping the header from everyone else before the service starts to believe it.
    await syncSharedGateway()
    if (!(await gatewayGuardsForwardedAddress(slug))) {
      throw new AuthOptionsError('The gateway could not be confirmed to guard this header, so nothing was changed', 503)
    }
  }

  try {
    await applySettings(projectId, slug, changes, ['auth'], (compose) => wireAuthSettings(compose, changes))
  } catch (error) {
    if (error instanceof SettingsRolledBack) throw new AuthOptionsError(error.message, 422)
    throw error
  }
}

export function saveAuthOptions(projectId: string, sent: unknown) {
  return withProjectLock(projectId, () => saveLocked(projectId, sent))
}
