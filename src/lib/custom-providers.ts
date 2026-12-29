import { TenantStorageError, storageTarget } from '@/lib/tenant-storage'

/**
 * Custom OAuth 2.0 and OIDC providers live in the project's auth service and are managed through its
 * admin API with the service key, which stays on the server. Their secrets never leave it again.
 */
export class CustomProviderError extends Error {
  constructor(
    message: string,
    readonly status = 502
  ) {
    super(message)
  }
}

export interface CustomProviderInput {
  type: 'oidc' | 'oauth2'
  identifier: string
  name: string
  clientId: string
  clientSecret: string
  issuer?: string
  authorizationUrl?: string
  tokenUrl?: string
  userinfoUrl?: string
  scopes?: string[]
}

const SHOWN = [
  'identifier', 'name', 'provider_type', 'client_id', 'issuer', 'authorization_url', 'token_url', 'userinfo_url',
  'scopes', 'enabled',
] as const

/** Only the fields that are safe to show, whatever the service sends back. */
export function providerFields(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(SHOWN.filter((k) => raw[k] !== undefined).map((k) => [k, raw[k]]))
}

export function customProviderBody(input: CustomProviderInput): Record<string, unknown> | string {
  const identifier = input.identifier?.startsWith('custom:') ? input.identifier : `custom:${input.identifier ?? ''}`
  if (!/^custom:[a-z0-9][a-z0-9:-]{0,42}$/.test(identifier)) return 'The identifier uses a-z, 0-9 and "-"'
  if (!input.name?.trim() || !input.clientId?.trim() || !input.clientSecret) {
    return 'Name, client ID and client secret are required'
  }
  const https = (u?: string) => /^https:\/\/\S+$/.test(u ?? '')
  const base = {
    provider_type: input.type,
    identifier,
    name: input.name.trim(),
    client_id: input.clientId.trim(),
    client_secret: input.clientSecret,
    scopes: input.scopes?.length ? input.scopes : input.type === 'oidc' ? ['openid', 'email', 'profile'] : ['email'],
  }
  if (input.type === 'oidc') {
    return https(input.issuer) ? { ...base, issuer: input.issuer } : 'The issuer must be an https:// address'
  }
  if (input.type !== 'oauth2') return 'The type is "oidc" or "oauth2"'
  if (![input.authorizationUrl, input.tokenUrl, input.userinfoUrl].every(https)) {
    return 'Authorization, token and user info URLs must be https:// addresses'
  }
  return { ...base, authorization_url: input.authorizationUrl, token_url: input.tokenUrl, userinfo_url: input.userinfoUrl }
}

async function call(projectId: string, path: string, init: RequestInit = {}) {
  let target
  try {
    target = await storageTarget(projectId)
  } catch (error) {
    if (error instanceof TenantStorageError) throw new CustomProviderError(error.message, error.status)
    throw error
  }
  const response = await fetch(`${target.apiUrl}/auth/v1/admin/custom-providers${path}`, {
    ...init,
    headers: { apikey: target.key, Authorization: `Bearer ${target.key}`, 'Content-Type': 'application/json' },
    redirect: 'manual',
  }).catch(() => {
    throw new CustomProviderError('The sign-in service is unreachable')
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = body?.msg || body?.message || `The sign-in service answered ${response.status}`
    throw new CustomProviderError(String(message).slice(0, 300), response.status < 500 ? response.status : 502)
  }
  return { body, callbackUrl: `${target.apiUrl}/auth/v1/callback` }
}

export async function listCustomProviders(projectId: string) {
  const { body, callbackUrl } = await call(projectId, '')
  return { providers: ((body.providers ?? []) as Record<string, unknown>[]).map(providerFields), callbackUrl }
}

export async function createCustomProvider(projectId: string, input: CustomProviderInput) {
  const body = customProviderBody(input)
  if (typeof body === 'string') throw new CustomProviderError(body, 400)
  const created = await call(projectId, '', { method: 'POST', body: JSON.stringify(body) })
  return providerFields(created.body)
}

export async function deleteCustomProvider(projectId: string, identifier: string) {
  if (!/^custom:[a-z0-9:-]+$/.test(identifier)) throw new CustomProviderError('Unknown provider', 404)
  // As it is: the service does not decode `%3A`, and the pattern above leaves nothing to escape.
  await call(projectId, `/${identifier}`, { method: 'DELETE' })
}
