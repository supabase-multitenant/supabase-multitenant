import { describe, expect, it } from 'vitest'

import { isOwnedElsewhere, readableEnv } from '../src/lib/env-owned'

describe('what the general settings editor sees', () => {
  const secrets = [
    'GOTRUE_EXTERNAL_GOOGLE_SECRET', 'GOTRUE_EXTERNAL_X_SECRET', 'JWT_KEYS', 'JWT_JWKS', 'SUPABASE_SECRET_KEY',
    'SUPABASE_PUBLISHABLE_KEY', 'SERVICE_ROLE_KEY_ASYMMETRIC', 'OPENAI_API_KEY', 'SMTP_PASS',
  ]

  it('has no provider secret, signing key, API key or mail password', () => {
    const rows = [...secrets, 'SITE_URL', 'ANON_KEY'].map((key) => ({ key, value: 'v' }))
    expect(Object.keys(readableEnv(rows))).toEqual(['SITE_URL', 'ANON_KEY'])
  })

  it('may still set the mail password, but no setting another screen owns', () => {
    expect(isOwnedElsewhere('SMTP_PASS')).toBe(false)
    for (const key of secrets.filter((k) => k !== 'SMTP_PASS')) expect(isOwnedElsewhere(key)).toBe(true)
  })
})
