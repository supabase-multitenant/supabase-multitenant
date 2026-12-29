import { describe, expect, it } from 'vitest'

import { AUTH_VERSION, newProjectAuth } from '../src/lib/new-project-auth'

const compose = (version: string) => `services:
  auth:
    image: supabase/gotrue:v${version}
    environment:
      A: 1
`

describe('a new project', () => {
  it('gets the proven auth version, never an older one', () => {
    expect(newProjectAuth(compose('2.196.0'))).toContain(`gotrue:v${AUTH_VERSION}`)
    expect(newProjectAuth(compose('2.1000.0'))).toContain('gotrue:v2.1000.0')
  })

  it('has the per-address limits on', () => {
    expect(newProjectAuth(compose(AUTH_VERSION))).toContain('GOTRUE_RATE_LIMIT_HEADER: ${GOTRUE_RATE_LIMIT_HEADER}')
  })
})
