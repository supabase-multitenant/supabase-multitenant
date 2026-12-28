/**
 * The parent domain of the panel's host.
 *
 * The session is host-only today. Earlier releases scoped it to this parent, and expiring such a
 * cookie needs the same `Domain` it was set with, which is what this is still for.
 */

/** Two-label public suffixes that would otherwise look like a safe parent. Not exhaustive — hence
 * the override — but it covers the cases where a wrong answer is realistic. */
const COMPOUND_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'me.uk', 'net.uk', 'sch.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au', 'id.au',
  'co.nz', 'net.nz', 'org.nz', 'govt.nz', 'ac.nz',
  'co.jp', 'ne.jp', 'or.jp', 'go.jp', 'ac.jp',
  'com.br', 'net.br', 'org.br', 'gov.br',
  'co.za', 'org.za', 'net.za', 'gov.za',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn',
  'com.mx', 'com.tr', 'com.tw', 'com.hk', 'com.sg', 'com.my',
  'co.in', 'net.in', 'org.in', 'gov.in',
  'co.kr', 'or.kr', 'co.il', 'com.ar', 'com.pl', 'com.ua',
])

export interface CookieDomainInput {
  /** The panel's own origin, e.g. from AUTH_URL. Used to derive the parent when nothing is forced. */
  authUrl?: string | null
  /** A hostname to use instead of parsing authUrl. */
  host?: string | null
  /** `AUTH_COOKIE_DOMAIN`: an explicit domain, or '' to force host-only. */
  explicit?: string | null
}

function hostFrom(input: CookieDomainInput): string | null {
  if (input.host) return input.host
  if (!input.authUrl) return null
  try {
    return new URL(input.authUrl).hostname
  } catch {
    // A bare host such as "example.com" is not a URL; accept it as one.
    return input.authUrl.replace(/^[a-z]+:\/\//i, '').split('/')[0] || null
  }
}

/**
 * The `Domain` attribute for the session cookie, or null for host-only.
 *
 * Null is a normal, correct answer: it is what a single-host deployment should get, and what any
 * unscopable host falls back to.
 */
export function resolveCookieDomain(input: CookieDomainInput = {}): string | null {
  // An explicit value wins, including an explicit empty string meaning "keep it host-only".
  if (input.explicit !== undefined && input.explicit !== null) {
    // Strip a port before anything else: a cookie Domain is a host, and `example.org:8443` would be
    // silently rejected by the browser, quietly turning single-sign-on off.
    const forced = input.explicit
      .trim()
      .replace(/^\./, '')
      .replace(/:\d+$/, '')
    return forced === '' ? null : `.${forced.toLowerCase()}`
  }

  const raw = hostFrom(input)
  if (!raw) return null

  const host = raw.trim().toLowerCase().replace(/\.$/, '')
  if (!host) return null
  if (host === 'localhost' || host.endsWith('.localhost')) return null
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null // a raw IP has no scopeable parent
  if (host.includes(':') && !host.includes('.')) return null // bare IPv6

  const labels = host.split('.').filter(Boolean)
  // "example.com" has no parent we may write to — its parent is a public suffix.
  if (labels.length < 3) return null

  const parent = labels.slice(1).join('.')
  if (!parent.includes('.')) return null
  if (COMPOUND_SUFFIXES.has(parent)) return null

  return `.${parent}`
}
