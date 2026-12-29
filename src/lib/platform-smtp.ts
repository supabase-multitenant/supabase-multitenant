/**
 * Platform-wide outgoing mail for the projects this panel creates.
 *
 * Every project is born with the in-stack fake mailer (`supabase-mail`), so no confirmation, invite
 * or recovery mail is ever delivered and a user who signs up can never confirm. The operator has one
 * real SMTP account for the whole platform; setting it once here makes every project use it.
 *
 * Variables (on the panel): PLATFORM_SMTP_HOST, PLATFORM_SMTP_PORT, PLATFORM_SMTP_USER,
 * PLATFORM_SMTP_PASS, PLATFORM_SMTP_FROM (the sender address), PLATFORM_SMTP_SENDER_NAME (optional).
 * All of host/port/user/pass/from are required; a half-set configuration is ignored rather than
 * applied, because a project pointed at a mail server it cannot log in to is worse than the fake
 * one: sign-up would look like it works and the mail would vanish.
 */

/** The value the generator writes for the fake mailer; only a project still on it may be migrated. */
export const FAKE_MAILER_HOST = 'supabase-mail'

export type SmtpEnv = Record<string, string | undefined>

export function platformSmtpEnv(env: SmtpEnv = process.env): Record<string, string> | null {
  const host = env.PLATFORM_SMTP_HOST?.trim()
  const port = env.PLATFORM_SMTP_PORT?.trim()
  const user = env.PLATFORM_SMTP_USER?.trim()
  const pass = env.PLATFORM_SMTP_PASS
  const from = env.PLATFORM_SMTP_FROM?.trim()
  if (!host || !port || !user || !pass || !from) return null
  if (!/^\d{1,5}$/.test(port)) return null
  if (!/^[^\s@]+@[^\s@]+$/.test(from)) return null

  return {
    SMTP_HOST: host,
    SMTP_PORT: port,
    SMTP_USER: user,
    SMTP_PASS: pass,
    SMTP_ADMIN_EMAIL: from,
    SMTP_SENDER_NAME: env.PLATFORM_SMTP_SENDER_NAME?.trim() || 'Supabase',
  }
}

/**
 * What to write into an existing project's `.env` on redeploy: the platform SMTP, but only if the
 * project is still on the fake mailer. A project whose owner set their own SMTP keeps it.
 */
export function smtpMigration(
  currentHost: string | undefined,
  platform: Record<string, string> | null
): Record<string, string> | null {
  if (!platform) return null
  if (currentHost !== undefined && currentHost !== FAKE_MAILER_HOST) return null
  return platform
}

/**
 * The platform's mail password only ever goes to the platform's mail server. It is write-only in the
 * editor, so a saved change of server keeps it in the file unless it is dropped here.
 * `after` is what the settings will be once the change is saved.
 */
export function mustDropPlatformPassword(after: SmtpEnv, platform: Record<string, string> | null): boolean {
  if (!platform || after.SMTP_PASS !== platform.SMTP_PASS) return false
  return ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER'].some((key) => after[key] !== platform[key])
}

/**
 * Mail through the platform's account is limited as Cloud limits its built-in mail
 * (https://supabase.com/docs/guides/auth/auth-smtp): only to members of the organization, two an
 * hour. A project with its own SMTP server is not limited. `PLATFORM_MAIL` marks a project the
 * limit applies to; projects set up before it have no mark and are left as they are.
 */
export const PLATFORM_MAIL_KEY = 'PLATFORM_MAIL'
const ADDRESSES = 'GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES'
const HOURLY = 'GOTRUE_RATE_LIMIT_EMAIL_SENT'
export const PLATFORM_MAILS_PER_HOUR = '2'

/** Where a project sends platform mail: the relay, which holds the platform's account. */
export const RELAY_HOST = 'smbt-mail'
export const RELAY_PORT = '2525'

export const usesRelay = (env: SmtpEnv) => env.SMTP_HOST === RELAY_HOST && env.SMTP_PORT === RELAY_PORT

/** A project's mail settings for the relay. The password is its own and opens nothing else. */
export function relaySmtpEnv(slug: string, password: string, platform: Record<string, string>): Record<string, string> {
  return { ...platform, SMTP_HOST: RELAY_HOST, SMTP_PORT: RELAY_PORT, SMTP_USER: slug, SMTP_PASS: password }
}

/** A project set up before the relay: it has the platform's own account in its file. */
export const holdsPlatformAccount = (env: SmtpEnv, platform: Record<string, string> | null) =>
  Boolean(platform) && ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].every((key) => env[key] === platform![key])

/** What a marked project's settings must become; `null` removes one. */
export function platformMailSettings(env: SmtpEnv, addresses: string[]): Record<string, string | null> {
  if (usesRelay(env)) {
    // `all`: it used the platform's account before the limit existed, and keeps what it had.
    if (env[PLATFORM_MAIL_KEY] === 'all') return {}
    // An empty list would mean "anyone" to the auth service.
    return { [PLATFORM_MAIL_KEY]: 'members', [ADDRESSES]: addresses.join(',') || 'nobody@invalid.invalid', [HOURLY]: PLATFORM_MAILS_PER_HOUR }
  }
  return { [PLATFORM_MAIL_KEY]: null, [ADDRESSES]: null, ...(env[HOURLY] === PLATFORM_MAILS_PER_HOUR ? { [HOURLY]: null } : {}) }
}

/** The changes that are not already so. */
export function pending(env: SmtpEnv, wanted: Record<string, string | null>): Record<string, string | null> {
  return Object.fromEntries(Object.entries(wanted).filter(([key, value]) => (env[key] ?? null) !== value))
}
