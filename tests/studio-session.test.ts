import { describe, expect, it } from 'vitest'

import {
  STUDIO_COOKIE,
  STUDIO_SESSION_TTL_MS,
  TICKET_TTL_MS,
  createStudioSession,
  issueTicket,
  readStudioSession,
  redeemTicket,
  revokeByPanelSession,
  revokeByUser,
  safeStudioPath,
} from '@/lib/studio-session'
import { SESSION_COOKIE_NAME } from '@/lib/session-cookie'

const grant = { userId: 'u1', panelSessionId: 'p1', slug: 'alpha' }
const expected = { slug: 'alpha', state: 's' }

describe('the Studio ticket', () => {
  it('works once', () => {
    const ticket = issueTicket(grant, 's')
    expect(redeemTicket(ticket, expected)).toEqual(grant)
    expect(redeemTicket(ticket, expected)).toBeNull()
  })

  it('dies within seconds', () => {
    expect(TICKET_TTL_MS).toBeLessThanOrEqual(60_000)
    const ticket = issueTicket(grant, 's', 1000)
    expect(redeemTicket(ticket, expected, 1000 + TICKET_TTL_MS)).toBeNull()
  })

  it('is bound to the project and to the browser that asked, and is spent by a wrong try', () => {
    const other = issueTicket(grant, 's')
    expect(redeemTicket(other, { slug: 'beta', state: 's' })).toBeNull()
    expect(redeemTicket(other, expected)).toBeNull()
    expect(redeemTicket(issueTicket(grant, 's'), { slug: 'alpha', state: 'x' })).toBeNull()
    expect(redeemTicket(issueTicket(grant, ''), { slug: 'alpha', state: '' })).toBeNull()
  })
})

describe('the Studio session', () => {
  it('opens its own project only, and expires', () => {
    const id = createStudioSession(grant, 1000)
    expect(readStudioSession(id, 'alpha', 2000)).toEqual(grant)
    expect(readStudioSession(id, 'beta', 2000)).toBeNull()
    expect(readStudioSession(id, 'alpha', 1000 + STUDIO_SESSION_TTL_MS)).toBeNull()
  })

  it('ends when the panel session signs out, along with unspent tickets', () => {
    const id = createStudioSession(grant)
    const ticket = issueTicket(grant, 's')
    const kept = createStudioSession({ ...grant, panelSessionId: 'p2' })
    revokeByPanelSession('p1')
    expect(readStudioSession(id, 'alpha')).toBeNull()
    expect(redeemTicket(ticket, expected)).toBeNull()
    expect(readStudioSession(kept, 'alpha')).not.toBeNull()
    revokeByUser('u1')
    expect(readStudioSession(kept, 'alpha')).toBeNull()
  })

  it('only redirects within the Studio host', () => {
    for (const bad of ['https://x.test', '//x.test', '/\\x.test', '/a\r\nb', '', null]) {
      expect(safeStudioPath(bad)).toBe('/')
    }
    expect(safeStudioPath('/project/default?a=1')).toBe('/project/default?a=1')
  })

  it('uses cookie names other hosts cannot plant', () => {
    expect(STUDIO_COOKIE.startsWith('__Host-')).toBe(true)
    expect(STUDIO_COOKIE).not.toBe(SESSION_COOKIE_NAME)
  })
})
