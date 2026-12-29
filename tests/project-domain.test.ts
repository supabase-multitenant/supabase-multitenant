import { describe, expect, it } from 'vitest'

import { projectDomainOf, publicUrlEntries } from '../src/lib/project-domain'
import { platformBaseDomainOrThrow } from '../src/lib/tenant-provisioning'

describe('where a project lives', () => {
  it('stays on the domain it was created with', () => {
    expect(projectDomainOf({ GW_API_HOST: 'shop.203.0.113.7.sslip.io' }, 'db.example.com')).toBe('203.0.113.7.sslip.io')
    expect(projectDomainOf({}, 'db.example.com')).toBe('db.example.com')
  })

  it('new projects go under the configured domain, else beside the panel', () => {
    expect(platformBaseDomainOrThrow('https://db.example.com', 'db.example.com')).toBe('db.example.com')
    expect(platformBaseDomainOrThrow('https://panel.example.com', '')).toBe('example.com')
  })

  it('moves the public address and the provider callbacks that used the old one', () => {
    const env = {
      API_EXTERNAL_URL: 'https://a.old.test',
      GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI: 'https://a.old.test/auth/v1/callback',
      GOTRUE_EXTERNAL_GITHUB_REDIRECT_URI: 'https://elsewhere.test/cb',
    }
    expect(publicUrlEntries(env, 'https://api.new.test')).toEqual({
      API_EXTERNAL_URL: 'https://api.new.test',
      SUPABASE_PUBLIC_URL: 'https://api.new.test',
      GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI: 'https://api.new.test/auth/v1/callback',
    })
    expect(publicUrlEntries(env, 'https://a.old.test')).toEqual({})
  })
})
