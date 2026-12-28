import { describe, expect, it } from 'vitest'

import { isForeignOriginWrite } from '@/lib/request-origin'

const panelUrl = 'https://panel.example.test'
const base = {
  method: 'POST',
  pathname: '/api/organizations',
  host: 'panel.example.test',
  panelUrl,
}

describe('requests from another origin', () => {
  it('refuses a write from a sibling host, or from an opaque origin', () => {
    for (const origin of ['https://alpha.example.test', 'http://evil.test', 'null']) {
      expect(isForeignOriginWrite({ ...base, origin })).toBe(true)
    }
  })

  it('allows its own origin, reads, and callers that send no Origin', () => {
    expect(isForeignOriginWrite({ ...base, origin: panelUrl })).toBe(false)
    expect(isForeignOriginWrite({ ...base, origin: null })).toBe(false)
    expect(isForeignOriginWrite({ ...base, method: 'GET', origin: 'https://a.test' })).toBe(false)
  })

  it('lets the panel post to a Studio sign-in, and nobody else', () => {
    const studio = { ...base, pathname: '/__studio/auth', host: 'alpha-studio.example.test' }
    expect(isForeignOriginWrite({ ...studio, origin: panelUrl })).toBe(false)
    expect(isForeignOriginWrite({ ...studio, origin: 'https://alpha.example.test' })).toBe(true)
    expect(isForeignOriginWrite({ ...studio, pathname: '/api/x', origin: panelUrl })).toBe(true)
  })
})
