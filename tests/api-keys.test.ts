import { createPublicKey, verify } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { enableKeyLines, newApiKeys } from '../src/lib/api-keys'

const COMPOSE = `services:
  auth:
    environment:
      #GOTRUE_JWT_KEYS: \${JWT_KEYS:-[]}
  rest:
    environment:
      # PGRST_JWT_SECRET: \${JWT_JWKS}
      PGRST_JWT_SECRET: \${JWT_JWKS:-\${JWT_SECRET}}
  realtime:
    environment:
      # For Podman, use: API_JWT_JWKS: \${JWT_JWKS}
      #API_JWT_JWKS: \${JWT_JWKS:-{"keys":[]}}
  storage:
    environment:
      #JWT_JWKS: \${JWT_JWKS:-{"keys":[]}}
  functions:
    environment:
      #SUPABASE_JWKS: \${JWT_JWKS:-{"keys":[]}}
`

describe('new API keys', () => {
  const keys = newApiKeys('the-legacy-secret')

  it('keeps the legacy secret verifiable beside the new signing key, and publishes no private part', () => {
    const jwks = JSON.parse(keys.JWT_JWKS).keys
    expect(jwks.map((k: { kty: string }) => k.kty)).toEqual(['EC', 'oct'])
    expect(Buffer.from(jwks[1].k, 'base64url').toString()).toBe('the-legacy-secret')
    expect(jwks[0].d).toBeUndefined()
    expect(JSON.parse(keys.JWT_KEYS)[0].d).toBeTruthy()
  })

  it('signs the two role keys with the published key', () => {
    const publicKey = createPublicKey({ key: JSON.parse(keys.JWT_JWKS).keys[0], format: 'jwk' })
    for (const [name, role] of [['ANON_KEY_ASYMMETRIC', 'anon'], ['SERVICE_ROLE_KEY_ASYMMETRIC', 'service_role']]) {
      const [h, p, s] = keys[name].split('.')
      expect(verify('SHA256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true)
      expect(JSON.parse(Buffer.from(p, 'base64url').toString()).role).toBe(role)
    }
  })

  it('has the platform shape and nothing compose would expand', () => {
    expect(keys.SUPABASE_PUBLISHABLE_KEY).toMatch(/^sb_publishable_[\w-]{22}_[\w-]{8}$/)
    expect(keys.SUPABASE_SECRET_KEY).toMatch(/^sb_secret_[\w-]{22}_[\w-]{8}$/)
    for (const value of Object.values(keys)) expect(value).not.toContain('$')
  })

  it('turns the compose lines on once, and refuses a file without them', () => {
    const on = enableKeyLines(COMPOSE)
    for (const name of ['GOTRUE_JWT_KEYS', 'API_JWT_JWKS', 'JWT_JWKS', 'SUPABASE_JWKS']) {
      expect(on).toMatch(new RegExp(`^      ${name}:`, 'm'))
    }
    expect(on).toContain('# For Podman, use: API_JWT_JWKS')
    expect(enableKeyLines(on)).toBe(on)
    expect(() => enableKeyLines('services:\n  storage:\n    environment:\n      A: 1\n')).toThrow(/JWT_JWKS/)
  })

  it('asks only for the lines of services the project has', () => {
    const coreOnly = COMPOSE.slice(0, COMPOSE.indexOf('  realtime:'))
    expect(enableKeyLines(coreOnly)).toMatch(/^      GOTRUE_JWT_KEYS:/m)
  })
})
