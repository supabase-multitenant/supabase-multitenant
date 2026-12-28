import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { adminToken, relayName } from '@/lib/pooler'

describe('the shared pooler', () => {
  it('signs a short-lived admin token', () => {
    const [header, claims, signature] = adminToken('secret', 1000).split('.')
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ role: 'anon', iat: 1000, exp: 1120 })
    expect(createHmac('sha256', 'secret').update(`${header}.${claims}`).digest('base64url')).toBe(signature)
  })

  it('names one relay per project', () => {
    expect(relayName('alpha-1')).toBe('smbt-relay-alpha-1')
  })
})
