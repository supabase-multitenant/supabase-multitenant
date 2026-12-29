import { describe, expect, it, vi } from 'vitest'

import { AUTH_PROVIDERS, ensureAuthProviderEnv, providerEnvEntries, validateProviderInput } from '../src/lib/auth-providers'
import { authUrlEntries, authUrls, validateAuthUrls } from '../src/lib/auth-urls'
import { customProviderBody, deleteCustomProvider, providerFields, updateCustomProvider } from '../src/lib/custom-providers'

// No project files here; the compose wiring is for a real project.
vi.mock('@/lib/db', () => ({ prisma: { project: { findUnique: async () => null } } }))
vi.mock('@/lib/tenant-storage', () => ({
  TenantStorageError: class extends Error {},
  storageTarget: async () => ({ apiUrl: 'https://p.example.test', key: 'k' }),
}))

const none = { hasSecret: false, hasClientId: false }

describe('providers with their own address', () => {
  it('requires the realm for Keycloak', () => {
    const input = { provider: 'keycloak', enabled: true, clientId: 'a', secret: 'b' }
    expect(validateProviderInput(input, none)).toMatch(/Realm URL/)
    expect(validateProviderInput({ ...input, url: 'https://id.example.com/realms/x' }, none)).toBeNull()
    expect(validateProviderInput({ ...input, url: 'https://a\nB=1' }, none)).toMatch(/https/)
  })

  it('removes an emptied address and never writes one for a provider without it', () => {
    const base = { enabled: true, url: '' }
    expect(providerEnvEntries({ ...base, provider: 'gitlab' }, 'https://a.com').GOTRUE_EXTERNAL_GITLAB_URL).toBeNull()
    expect('GOTRUE_EXTERNAL_GOOGLE_URL' in providerEnvEntries({ ...base, provider: 'google' }, 'https://a.com')).toBe(false)
  })

  it('passes every provider to the auth service, and the custom callback base', () => {
    const out = ensureAuthProviderEnv('services:\n  auth:\n    environment:\n      A: 1\n')
    for (const p of AUTH_PROVIDERS) expect(out).toContain(`GOTRUE_EXTERNAL_${p.id.toUpperCase()}_SECRET:`)
    expect(out).toContain('GOTRUE_EXTERNAL_KEYCLOAK_URL:')
    expect(out).toContain('GOTRUE_CUSTOM_OAUTH_EXTERNAL_URL: ${API_EXTERNAL_URL}/auth/v1')
    expect(ensureAuthProviderEnv(out)).toBe(out)
  })
})

describe('redirect URLs', () => {
  it('takes web addresses, wildcards and app schemes', () => {
    const urls = { siteUrl: 'https://a.com', redirectUrls: ['https://a.com/**', 'myapp://cb', 'http://localhost:3000/*'] }
    expect(validateAuthUrls(urls)).toBeNull()
    expect(authUrls(authUrlEntries(urls))).toEqual(urls)
  })

  it('refuses what would break the list or run code', () => {
    for (const bad of ['a,b', 'javascript://x', 'https://a.com/[', 'https://a.com/{', 'no-scheme', 'https://a b']) {
      expect(validateAuthUrls({ siteUrl: 'https://a.com', redirectUrls: [bad] })).toMatch(/redirect/i)
    }
    expect(validateAuthUrls({ siteUrl: 'myapp://x', redirectUrls: [] })).toMatch(/site URL/i)
  })
})

describe('custom providers', () => {
  it('removes by the identifier as it is, colon and all', async () => {
    const fetched = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetched)
    await deleteCustomProvider('p', 'custom:acme')
    expect(fetched.mock.calls[0]).toMatchObject(['https://p.example.test/auth/v1/admin/custom-providers/custom:acme', { method: 'DELETE' }])
    vi.unstubAllGlobals()
  })

  const oidc = { type: 'oidc' as const, identifier: 'acme', name: 'Acme', clientId: 'id', clientSecret: 's', issuer: 'https://id.acme.test' }

  it('edits in place and keeps the secret when none is typed', async () => {
    const stored = { provider_type: 'oidc', identifier: 'custom:acme', name: 'Acme', client_id: 'id', issuer: 'https://id.acme.test', scopes: ['openid'] }
    const fetched = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(stored), { status: 200 }))
    vi.stubGlobal('fetch', fetched)
    await updateCustomProvider('p', 'custom:acme', { name: 'New', identifier: 'custom:other', clientSecret: '' })
    const [url, init] = fetched.mock.calls[1]
    expect(url).toBe('https://p.example.test/auth/v1/admin/custom-providers/custom:acme')
    expect(init?.method).toBe('PUT')
    expect(JSON.parse(String(init?.body))).toEqual({ name: 'New', client_id: 'id', issuer: 'https://id.acme.test', scopes: ['openid'] })
    await updateCustomProvider('p', 'custom:acme', { enabled: false, clientSecret: 'n' })
    expect(JSON.parse(String(fetched.mock.calls[3][1]?.body))).toMatchObject({ enabled: false, client_secret: 'n' })
    vi.unstubAllGlobals()
  })

  it('prefixes the identifier and asks for the basic scopes', () => {
    expect(customProviderBody(oidc)).toMatchObject({ identifier: 'custom:acme', scopes: ['openid', 'email', 'profile'] })
  })

  it('insists on https', () => {
    expect(customProviderBody({ ...oidc, issuer: 'http://id.acme.test' })).toMatch(/https/)
  })

  it('never hands a secret back', () => {
    expect(providerFields({ identifier: 'custom:acme', client_secret: 's', client_secret_encrypted: 'x' })).toEqual({
      identifier: 'custom:acme',
    })
  })
})
