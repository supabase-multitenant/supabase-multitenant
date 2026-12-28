import { describe, expect, it } from 'vitest'

import { withResourceLimits } from '../src/lib/resource-limits'

const compose = `name: p
services:
  db:
    image: postgres
    ports: []
  auth:
    image: gotrue
    mem_limit: 1g
  other:
    image: x
volumes:
  db-config:`

describe('resource limits', () => {
  it('caps known services and leaves the rest of the file alone', () => {
    const out = withResourceLimits(compose)
    expect(out).toContain('  db:\n    mem_limit: 2g\n    memswap_limit: 2g\n    cpus: 2\n    image: postgres')
    expect(out).toContain('volumes:\n  db-config:')
    expect(out).toContain('  other:\n    image: x')
  })

  it('keeps a limit that is already there, and is safe to run twice', () => {
    const once = withResourceLimits(compose)
    expect(once).toContain('mem_limit: 1g')
    expect(withResourceLimits(once)).toBe(once)
  })

  it('touches only the services it is asked to', () => {
    expect(withResourceLimits(compose, ['other'])).toBe(compose)
  })
})
