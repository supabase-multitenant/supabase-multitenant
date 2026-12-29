/**
 * The site address and the other addresses a sign-in may return to. GoTrue takes the list as one
 * comma-separated value and accepts `*` and `**` wildcards; mobile apps use their own schemes.
 */
export interface AuthUrls {
  siteUrl: string
  redirectUrls: string[]
}

// No commas (the list separator), and no `[` or `{`: a broken pattern stops the auth service.
const ADDRESS = /^[a-z][a-z0-9+.-]*:\/\/[A-Za-z0-9\-._~:/?#@!&()*+;=%]*$/i

export function authUrls(env: Record<string, string>): AuthUrls {
  return {
    siteUrl: env.SITE_URL ?? '',
    redirectUrls: (env.ADDITIONAL_REDIRECT_URLS ?? '').split(',').map((u) => u.trim()).filter(Boolean),
  }
}

function parses(address: string): boolean {
  try {
    decodeURI(address)
    return Boolean(new URL(address).host)
  } catch {
    return false
  }
}

/** Returns an error message, or null when the addresses can be applied. */
export function validateAuthUrls(input: AuthUrls): string | null {
  if (!/^https?:\/\//i.test(input.siteUrl.trim()) || !ADDRESS.test(input.siteUrl.trim()) || !parses(input.siteUrl.trim())) {
    return 'The site URL must be a full http:// or https:// address'
  }
  if (input.redirectUrls.length > 100) return 'At most 100 redirect URLs'
  const bad = input.redirectUrls.find((u) => !ADDRESS.test(u.trim()) || /^(javascript|data|file):/i.test(u.trim()))
  if (bad !== undefined) return `Not a usable redirect URL: ${bad.slice(0, 80)}`
  return null
}

export function authUrlEntries(input: AuthUrls): Record<string, string> {
  return {
    SITE_URL: input.siteUrl.trim(),
    ADDITIONAL_REDIRECT_URLS: [...new Set(input.redirectUrls.map((u) => u.trim()))].join(','),
  }
}
