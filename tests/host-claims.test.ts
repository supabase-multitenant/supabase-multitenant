import { describe, expect, it } from 'vitest'

import { isPlatformSet } from '../src/lib/env-owned'
import { freeName, namesHost } from '../src/lib/host-claims'

describe('hostnames', () => {
  it('finds a claimed host in files and labels', () => {
    expect(namesHost('rule: "Host(`hub.example.com`) && Path(`/x`)"', 'hub.example.com')).toBe(true)
    expect(namesHost('traefik.http.routers.a.rule=Host(`a.test`, `B.test`),x=1', 'b.test')).toBe(true)
    expect(namesHost('rule: Host(`hub.example.com`)', 'example.com')).toBe(false)
  })

  it('never gives two projects one address', () => {
    expect(freeName('shop', [])).toBe('shop')
    expect(freeName('shop', ['shop-1798000000000'])).toBe('shop-2')
    expect(freeName('shop', ['shop-1798000000000', 'shop-2-1798000000001'])).not.toBe('shop')
  })
})

it('keeps the editor away from what routing is built from', () => {
  expect(['GW_API_HOST', 'GW_STUDIO_HOST', 'GATEWAY_SLOT'].every(isPlatformSet)).toBe(true)
  expect(isPlatformSet('API_EXTERNAL_URL')).toBe(false)
})
