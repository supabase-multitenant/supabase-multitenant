import { describe, expect, it } from 'vitest'

import { freshProjectSecrets } from '../src/lib/fresh-secrets'
import { readKeyRole, verifyProjectKey } from '../src/lib/supabase-jwt'

describe('generated project secrets', () => {
  it('signs both API keys with the new JWT secret', () => {
    const s = freshProjectSecrets()
    for (const [key, role] of [['ANON_KEY', 'anon'], ['SERVICE_ROLE_KEY', 'service_role']]) {
      expect(verifyProjectKey(s[key], s.JWT_SECRET)).toBe(true)
      expect(readKeyRole(s[key])).toBe(role)
      expect(s[key]).not.toContain('=')
    }
    expect(s.VAULT_ENC_KEY).toHaveLength(32)
    expect(s.POSTGRES_PASSWORD).toMatch(/^[0-9a-f]{32}$/)
    expect(freshProjectSecrets().JWT_SECRET).not.toBe(s.JWT_SECRET)
  })
})
