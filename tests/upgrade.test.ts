import { describe, expect, it } from 'vitest'

import { UpgradeError, serviceImages, withImages } from '@/lib/upgrade'

const compose = `services:
  db:
    image: supabase/postgres:17.6.1.136
  rest:
    image: postgrest/postgrest:v14.17
volumes:
  db-config:`

describe('changing image versions', () => {
  it('changes only the version of the named service', () => {
    const out = withImages(compose, { rest: 'postgrest/postgrest:v13.0.0', functions: 'x/y:1' })
    expect(serviceImages(out.compose).rest).toBe('postgrest/postgrest:v13.0.0')
    expect(out.changes).toHaveLength(1)
    expect(out.compose).toContain('volumes:\n  db-config:')
  })

  it('refuses another source of an image and a database major upgrade', () => {
    expect(() => withImages(compose, { rest: 'evil/postgrest:v14.17' })).toThrow(UpgradeError)
    expect(() => withImages(compose, { rest: 'postgrest/postgrest:v1\n    privileged: true' })).toThrow(UpgradeError)
    expect(() => withImages(compose, { db: 'supabase/postgres:18.0.0.1' })).toThrow(UpgradeError)
  })
})
