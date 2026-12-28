/**
 * Refuse state-changing requests that a browser sends from another origin.
 *
 * Project hosts are siblings of the panel, which browsers treat as the same site, so SameSite
 * cookies alone do not stop them. Browsers always send `Origin` on such requests; callers without
 * one (curl, API tokens) are not riding on anybody's cookie.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Auth.js checks its own CSRF token on these, and OAuth providers post back cross-origin. */
const SELF_PROTECTED = ['/api/auth/callback/', '/api/auth/signin', '/api/auth/signout']

export function isForeignOriginWrite(input: {
  method: string
  pathname: string
  origin: string | null
  host: string | null
  panelUrl?: string | null
}): boolean {
  const { method, pathname, origin, host, panelUrl } = input
  if (SAFE_METHODS.has(method.toUpperCase()) || origin === null) return false
  if (SELF_PROTECTED.some((prefix) => pathname.startsWith(prefix))) return false

  let from: URL
  try {
    from = new URL(origin)
  } catch {
    return true
  }
  if (host && from.host === host.toLowerCase()) return false
  // The one intended crossing: the panel handing a Studio ticket to a Studio host.
  if (pathname === '/__studio/auth' && panelUrl) {
    try {
      return from.origin !== new URL(panelUrl).origin
    } catch {
      return true
    }
  }
  return true
}
