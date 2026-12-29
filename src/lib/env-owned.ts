/**
 * Settings the general editor neither receives nor writes: each has its own screen, or is a secret
 * that only goes in. Without this the editor handed client secrets and the private signing key to
 * anyone with `env:read`, and saving a form opened earlier undid what the other screens had saved.
 */
const OWNED = [
  /^GOTRUE_/, // sign-in providers, e-mail templates and the sign-in settings, secrets among them
  /^(JWT_KEYS|JWT_JWKS|ANON_KEY_ASYMMETRIC|SERVICE_ROLE_KEY_ASYMMETRIC)$/, // signing keys
  /^SUPABASE_(PUBLISHABLE|SECRET)_KEY$/,
  /^OPENAI_(API_KEY|BASE_URL)$/, // the assistant card
]

/** Write-only: never sent to the browser, saved when the user types a new one. */
const WRITE_ONLY = /^SMTP_PASS$/

export const isOwnedElsewhere = (key: string) => OWNED.some((pattern) => pattern.test(key))

export function readableEnv(rows: Array<{ key: string; value: string }>): Record<string, string> {
  return Object.fromEntries(rows.filter((r) => !isOwnedElsewhere(r.key) && !WRITE_ONLY.test(r.key)).map((r) => [r.key, r.value]))
}

/**
 * Set by the platform and shown, never written from the editor: the project's hostnames and gateway
 * slot. Routing is built from them, so a changed one could claim an address that is not the project's.
 */
export const isPlatformSet = (key: string) => /^(GATEWAY_|GW_|PLATFORM_MAIL$)/.test(key)

/** Once a project has signing keys, these three change only by rotating, which keeps the sets in step. */
export const ROTATE_ONLY = ['JWT_SECRET', 'ANON_KEY', 'SERVICE_ROLE_KEY']
