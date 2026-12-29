import { describe, expect, it } from 'vitest'

import { guardForwardedAddress } from '../src/lib/gateway'
import { parseGatewayDump } from '../src/lib/tenant-gateway-apply'

const LISTENER = `              http_filters:
                - name: envoy.filters.http.router
`

describe('Sb-Forwarded-For at the gateway', () => {
  it('is removed unless the call has this project secret key, before anything else runs', () => {
    const guarded = guardForwardedAddress(LISTENER, 'sb_secret_abc-1')
    expect(guarded).toContain('local SECRET = "sb_secret_abc-1"')
    expect(guarded.indexOf('headers:remove("sb-forwarded-for")')).toBeLessThan(guarded.indexOf('envoy.filters.http.router'))
  })

  it('is always removed for a project without one', () => {
    expect(guardForwardedAddress(LISTENER, undefined)).toContain('local SECRET = ""')
  })

  it('leaves a template without filters as it is', () => {
    expect(guardForwardedAddress('resources:', 'x')).toBe('resources:')
  })

  it('reads what envoy has in force from its own dump format', () => {
    const found = parseGatewayDump(
      JSON.stringify({
        configs: [
          { dynamic_active_clusters: [{ cluster: { name: 'p-auth' } }] },
          { dynamic_listeners: [{ name: 'supabase-p', active_state: { listener: { x: 'sb-forwarded-for' } } }, { name: 'supabase-q' }] },
        ],
      })
    )
    expect([...found.clusters]).toEqual(['p-auth'])
    expect([...found.listeners.keys()]).toEqual(['supabase-p'])
  })
})
