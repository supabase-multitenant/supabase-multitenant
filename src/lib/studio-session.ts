/**
 * Sign-in for a project's Studio host.
 *
 * The panel session never leaves the panel's own host. A Studio host gets its own, much narrower
 * sign-in: the panel issues a ticket (one use, seconds to live, one user, one project), the Studio
 * host exchanges it for a session that opens that project's Studio and nothing else.
 *
 * Both live in memory on purpose: signing out revokes them at once, and a panel restart forgets
 * them all, which fails closed. The browser then fetches a fresh ticket by itself on its next page
 * load, as long as the panel session is still good.
 */
import { randomBytes } from 'node:crypto'

export const STUDIO_COOKIE = '__Host-smbt-studio'
export const STUDIO_STATE_COOKIE = '__Host-smbt-studio-state'
export const TICKET_TTL_MS = 30_000
export const STUDIO_SESSION_TTL_MS = 8 * 60 * 60 * 1000

export interface StudioGrant {
  userId: string
  /** Id of the panel session this came from, so signing out of it ends this too. */
  panelSessionId: string
  slug: string
}

type Entry = StudioGrant & { expiresAt: number }
type Ticket = Entry & { state: string }

interface Store {
  tickets: Map<string, Ticket>
  sessions: Map<string, Entry>
}

// Route handlers are bundled separately; one store has to be shared by all of them.
const holder = globalThis as unknown as { smbtStudioStore?: Store }
const store: Store = (holder.smbtStudioStore ??= { tickets: new Map(), sessions: new Map() })

export const randomToken = (): string => randomBytes(32).toString('base64url')

function sweep(now: number): void {
  for (const map of [store.tickets, store.sessions]) {
    for (const [key, entry] of map) if (entry.expiresAt <= now) map.delete(key)
  }
}

export function issueTicket(grant: StudioGrant, state: string, now = Date.now()): string {
  sweep(now)
  const ticket = randomToken()
  store.tickets.set(ticket, { ...grant, state, expiresAt: now + TICKET_TTL_MS })
  return ticket
}

/** Spends the ticket whether or not it turns out to be good. */
export function redeemTicket(
  ticket: string,
  expected: { slug: string; state: string },
  now = Date.now()
): StudioGrant | null {
  const entry = store.tickets.get(ticket)
  if (!entry) return null
  store.tickets.delete(ticket)
  if (entry.expiresAt <= now) return null
  if (entry.slug !== expected.slug || !expected.state || entry.state !== expected.state) return null
  return { userId: entry.userId, panelSessionId: entry.panelSessionId, slug: entry.slug }
}

export function createStudioSession(grant: StudioGrant, now = Date.now()): string {
  const id = randomToken()
  store.sessions.set(id, { ...grant, expiresAt: now + STUDIO_SESSION_TTL_MS })
  return id
}

/** The session, only if it is live and was issued for this project. */
export function readStudioSession(id: string, slug: string, now = Date.now()): StudioGrant | null {
  const entry = store.sessions.get(id)
  if (!entry || entry.expiresAt <= now || entry.slug !== slug) return null
  return { userId: entry.userId, panelSessionId: entry.panelSessionId, slug: entry.slug }
}

function revoke(match: (entry: Entry) => boolean): void {
  for (const map of [store.tickets, store.sessions]) {
    for (const [key, entry] of map) if (match(entry)) map.delete(key)
  }
}

export const revokeByPanelSession = (panelSessionId: string): void =>
  revoke((entry) => entry.panelSessionId === panelSessionId)

export const revokeByUser = (userId: string): void => revoke((entry) => entry.userId === userId)

/** A path on the Studio host, never another site. */
export function safeStudioPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/'
  return /[\u0000-\u001f\u007f]/.test(raw) ? '/' : raw
}
