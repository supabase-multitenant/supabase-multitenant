import fs from 'node:fs/promises'
import path from 'node:path'

import { ensureAuthProviderEnv } from '@/lib/auth-providers'
import { prisma } from '@/lib/db'
import { getProjectsBasePath } from '@/lib/paths'
import { applySettings } from '@/lib/settings-apply'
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

/** With `keepSecret` an empty secret is left out, which keeps the stored one. */
export function customProviderBody(input: CustomProviderInput, keepSecret = false): Record<string, unknown> | string {
  const identifier = input.identifier?.startsWith('custom:') ? input.identifier : `custom:${input.identifier ?? ''}`
  if (!/^custom:[a-z0-9][a-z0-9:-]{0,42}$/.test(identifier)) return 'The identifier uses a-z, 0-9 and "-"'
  if (!input.name?.trim() || !input.clientId?.trim() || (!input.clientSecret && !keepSecret)) {
    return keepSecret ? 'Name and client ID are required' : 'Name, client ID and client secret are required'
  }
  const https = (u?: string) => /^https:\/\/\S+$/.test(u ?? '')
  const base = {
    provider_type: input.type,
    identifier,
    name: input.name.trim(),
    client_id: input.clientId.trim(),
    ...(input.clientSecret ? { client_secret: input.clientSecret } : {}),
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
  // No JSON and a gateway status: nothing behind the project's address yet.
  if (!body?.msg && !body?.message && [404, 502, 503].includes(response.status)) {
    throw new CustomProviderError('The sign-in service is not answering. Deploy the project, or wait until it has started.')
  }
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

/**
 * The auth service has to be told where these providers come back to; without it they send people to
 * `/callback`, which no project address serves. Projects created before that line get it here.
 */
async function wireCallback(projectId: string) {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true } })
  if (!project) throw new CustomProviderError('No such project', 404)
  const file = path.join(getProjectsBasePath(), project.slug, 'docker', 'docker-compose.yml')
  const compose = await fs.readFile(file, 'utf8').catch(() => null)
  if (compose === null || ensureAuthProviderEnv(compose) === compose) return
  try {
    await applySettings(projectId, project.slug, {}, ['auth'], ensureAuthProviderEnv)
  } catch (error) {
    throw new CustomProviderError(error instanceof Error ? error.message : 'Could not prepare the sign-in service')
  }
}

export async function createCustomProvider(projectId: string, input: CustomProviderInput) {
  const body = customProviderBody(input)
  if (typeof body === 'string') throw new CustomProviderError(body, 400)
  await wireCallback(projectId)
  const created = await call(projectId, '', { method: 'POST', body: JSON.stringify(body) })
  return providerFields(created.body)
}

/**
 * Changes a provider in place. The identifier and type stay, so the people who signed in with it keep
 * their accounts. What is not sent stays as it is; an empty secret keeps the stored one.
 */
export async function updateCustomProvider(
  projectId: string,
  identifier: string,
  input: Partial<CustomProviderInput> & { enabled?: boolean }
) {
  if (!/^custom:[a-z0-9:-]+$/.test(identifier)) throw new CustomProviderError('Unknown provider', 404)
  await wireCallback(projectId)
  const stored = (await call(projectId, `/${identifier}`)).body as Record<string, unknown>
  const text = (sent: string | undefined, key: string) => sent ?? (stored[key] as string | undefined)
  const body = customProviderBody(
    {
      type: stored.provider_type as 'oidc' | 'oauth2',
      identifier,
      name: text(input.name, 'name') ?? '',
      clientId: text(input.clientId, 'client_id') ?? '',
      clientSecret: input.clientSecret ?? '',
      issuer: text(input.issuer, 'issuer'),
      authorizationUrl: text(input.authorizationUrl, 'authorization_url'),
      tokenUrl: text(input.tokenUrl, 'token_url'),
      userinfoUrl: text(input.userinfoUrl, 'userinfo_url'),
      scopes: input.scopes ?? (stored.scopes as string[] | undefined),
    },
    true
  )
  if (typeof body === 'string') throw new CustomProviderError(body, 400)
  delete body.identifier
  delete body.provider_type
  if (typeof input.enabled === 'boolean') body.enabled = input.enabled
  const updated = await call(projectId, `/${identifier}`, { method: 'PUT', body: JSON.stringify(body) })
  return providerFields(updated.body)
}

export async function deleteCustomProvider(projectId: string, identifier: string) {
  if (!/^custom:[a-z0-9:-]+$/.test(identifier)) throw new CustomProviderError('Unknown provider', 404)
  // As it is: the service does not decode `%3A`, and the pattern above leaves nothing to escape.
  await call(projectId, `/${identifier}`, { method: 'DELETE' })
}
