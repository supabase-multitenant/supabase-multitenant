/**
 * The auth service's settings that have a switch or a field in the panel. `key` is the name in the
 * project's `.env`; the upstream compose file already maps a few under its own names.
 */
export type FieldType = 'bool' | 'int' | 'duration' | 'choice' | 'text' | 'secret'

export interface AuthField {
  key: string
  label: string
  group: string
  type: FieldType
  options?: Array<[value: string, label: string]>
  hint?: string
  min?: number
  max?: number
}

const f = (group: string, key: string, label: string, type: FieldType, more: Partial<AuthField> = {}): AuthField => ({ group, key, label, type, ...more })
const rate = (key: string, label: string, hint: string) => f('Rate limits', `GOTRUE_RATE_LIMIT_${key}`, label, 'int', { min: 1, max: 1_000_000, hint })

const SYMBOLS = '!@#$%^&*()_+-=[]{};<>?,./~'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const DIGITS = '0123456789'

/** Hook name in the service, and what Cloud calls it. */
export const HOOKS = [
  ['CUSTOM_ACCESS_TOKEN', 'Customize access token'],
  ['SEND_EMAIL', 'Send e-mail'],
  ['SEND_SMS', 'Send SMS'],
  ['BEFORE_USER_CREATED', 'Before a user is created'],
  ['PASSWORD_VERIFICATION_ATTEMPT', 'Password verification attempt'],
  ['MFA_VERIFICATION_ATTEMPT', 'MFA verification attempt'],
] as const

export const NOTIFICATIONS = [
  ['PASSWORD_CHANGED', 'Password changed'],
  ['EMAIL_CHANGED', 'E-mail address changed'],
  ['PHONE_CHANGED', 'Phone number changed'],
  ['IDENTITY_LINKED', 'Sign-in method linked'],
  ['IDENTITY_UNLINKED', 'Sign-in method removed'],
  ['MFA_FACTOR_ENROLLED', 'Second factor added'],
  ['MFA_FACTOR_UNENROLLED', 'Second factor removed'],
] as const

/**
 * The service ignores every per-address limit unless it is told which header holds the caller's
 * address. Traefik sets `X-Real-Ip` itself and drops what a client sends. Mails and SMS per hour are
 * counted without it.
 */
export const RATE_LIMIT_HEADER = 'GOTRUE_RATE_LIMIT_HEADER'
export const CALLER_ADDRESS_HEADER = 'X-Real-Ip'

export const AUTH_FIELDS: AuthField[] = [
  f('Sign-ups', 'DISABLE_SIGNUP', 'Stop new sign-ups', 'bool'),
  f('Sign-ups', 'ENABLE_ANONYMOUS_USERS', 'Anonymous sign-in', 'bool'),
  f('Sign-ups', 'ENABLE_EMAIL_SIGNUP', 'E-mail sign-in', 'bool'),
  f('Sign-ups', 'ENABLE_EMAIL_AUTOCONFIRM', 'Skip e-mail confirmation', 'bool'),
  f('Sign-ups', 'GOTRUE_SECURITY_MANUAL_LINKING_ENABLED', 'Users may link further sign-in methods', 'bool'),

  f('Passwords', 'GOTRUE_PASSWORD_MIN_LENGTH', 'Minimum length', 'int', { min: 6, max: 72 }),
  f('Passwords', 'GOTRUE_PASSWORD_REQUIRED_CHARACTERS', 'Must contain', 'choice', {
    options: [
      [`${LOWER}${UPPER}:${DIGITS}`, 'Letters and digits'],
      [`${LOWER}:${UPPER}:${DIGITS}`, 'Lower case, upper case and digits'],
      [`${LOWER}:${UPPER}:${DIGITS}:${SYMBOLS}`, 'Lower case, upper case, digits and symbols'],
    ],
  }),
  f('Passwords', 'GOTRUE_PASSWORD_HIBP_ENABLED', 'Refuse leaked passwords (asks haveibeenpwned.org)', 'bool'),
  f('Passwords', 'GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION', 'Ask to confirm again before a password change', 'bool'),

  f('Sessions', 'GOTRUE_SESSIONS_TIMEBOX', 'Sign out after', 'duration', { hint: 'e.g. 24h; empty: never' }),
  f('Sessions', 'GOTRUE_SESSIONS_INACTIVITY_TIMEOUT', 'Sign out when unused for', 'duration', { hint: 'e.g. 8h' }),
  f('Sessions', 'GOTRUE_SESSIONS_SINGLE_PER_USER', 'One session per user', 'bool'),
  f('Sessions', 'GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL', 'Refresh token reuse window (seconds)', 'int', { min: 0, max: 600 }),

  f('CAPTCHA', 'GOTRUE_SECURITY_CAPTCHA_ENABLED', 'Require a CAPTCHA', 'bool'),
  f('CAPTCHA', 'GOTRUE_SECURITY_CAPTCHA_PROVIDER', 'Provider', 'choice', { options: [['hcaptcha', 'hCaptcha'], ['turnstile', 'Cloudflare Turnstile']] }),
  f('CAPTCHA', 'GOTRUE_SECURITY_CAPTCHA_SECRET', 'Secret key', 'secret'),

  f('Rate limits', RATE_LIMIT_HEADER, 'Limit calls per caller address', 'choice', {
    options: [[CALLER_ADDRESS_HEADER, 'On']],
    hint: 'On for new projects. Without it the per-address limits below do nothing',
  }),
  f('Rate limits', 'GOTRUE_SECURITY_SB_FORWARDED_FOR_ENABLED', 'Count the visitor your server names (Sb-Forwarded-For)', 'bool', {
    hint: 'For apps that sign people in from their own server. Honoured only with the secret key (sb_secret_…)',
  }),
  f('Rate limits', 'GOTRUE_SMTP_MAX_FREQUENCY', 'Minimum time between mails to one user', 'duration', { hint: 'default 1m' }),
  rate('EMAIL_SENT', 'E-mails per hour', 'default 30'),
  rate('SMS_SENT', 'SMS per hour', 'default 30'),
  rate('VERIFY', 'Code checks per 5 minutes and address', 'default 30'),
  rate('TOKEN_REFRESH', 'Token refreshes per 5 minutes and address', 'default 150'),
  rate('OTP', 'Sign-ups and one-time codes per 5 minutes and address', 'default 30'),
  rate('ANONYMOUS_USERS', 'Anonymous sign-ins per hour and address', 'default 30'),

  f('Phone', 'ENABLE_PHONE_SIGNUP', 'Phone sign-in', 'bool'),
  f('Phone', 'ENABLE_PHONE_AUTOCONFIRM', 'Skip phone confirmation', 'bool'),
  f('Phone', 'GOTRUE_SMS_PROVIDER', 'SMS provider', 'choice', {
    options: [['twilio', 'Twilio'], ['twilio_verify', 'Twilio Verify'], ['messagebird', 'MessageBird'], ['textlocal', 'Textlocal'], ['vonage', 'Vonage']],
  }),
  f('Phone', 'GOTRUE_SMS_TWILIO_ACCOUNT_SID', 'Twilio account SID', 'text'),
  f('Phone', 'GOTRUE_SMS_TWILIO_AUTH_TOKEN', 'Twilio auth token', 'secret'),
  f('Phone', 'GOTRUE_SMS_TWILIO_MESSAGE_SERVICE_SID', 'Twilio message service SID', 'text'),
  f('Phone', 'GOTRUE_SMS_TWILIO_VERIFY_ACCOUNT_SID', 'Twilio Verify account SID', 'text'),
  f('Phone', 'GOTRUE_SMS_TWILIO_VERIFY_AUTH_TOKEN', 'Twilio Verify auth token', 'secret'),
  f('Phone', 'GOTRUE_SMS_TWILIO_VERIFY_MESSAGE_SERVICE_SID', 'Twilio Verify service SID', 'text'),
  f('Phone', 'GOTRUE_SMS_MESSAGEBIRD_ACCESS_KEY', 'MessageBird access key', 'secret'),
  f('Phone', 'GOTRUE_SMS_MESSAGEBIRD_ORIGINATOR', 'MessageBird sender', 'text'),
  f('Phone', 'GOTRUE_SMS_TEXTLOCAL_API_KEY', 'Textlocal API key', 'secret'),
  f('Phone', 'GOTRUE_SMS_TEXTLOCAL_SENDER', 'Textlocal sender', 'text'),
  f('Phone', 'GOTRUE_SMS_VONAGE_API_KEY', 'Vonage API key', 'text'),
  f('Phone', 'GOTRUE_SMS_VONAGE_API_SECRET', 'Vonage API secret', 'secret'),
  f('Phone', 'GOTRUE_SMS_VONAGE_FROM', 'Vonage sender', 'text'),
  f('Phone', 'GOTRUE_SMS_TEMPLATE', 'SMS text', 'text', { hint: 'e.g. Your code is {{ .Code }}' }),
  f('Phone', 'GOTRUE_SMS_TEST_OTP', 'Test numbers with fixed codes', 'text', { hint: 'number:code,number:code — no SMS is sent to these' }),
  f('Phone', 'GOTRUE_MFA_PHONE_ENROLL_ENABLED', 'Second factor by phone: enrol', 'bool'),
  f('Phone', 'GOTRUE_MFA_PHONE_VERIFY_ENABLED', 'Second factor by phone: verify', 'bool'),

  ...NOTIFICATIONS.map(([id, label]) => f('Security e-mails', `GOTRUE_MAILER_NOTIFICATIONS_${id}_ENABLED`, label, 'bool')),

  ...HOOKS.flatMap(([id, label]) => [
    f('Hooks', `GOTRUE_HOOK_${id}_URI`, `${label}: address`, 'text', { hint: 'pg-functions://postgres/public/my_hook or https://…' }),
    f('Hooks', `GOTRUE_HOOK_${id}_SECRETS`, `${label}: signing secret (https only)`, 'secret'),
  ]),
]

const byKey = new Map(AUTH_FIELDS.map((field) => [field.key, field]))

/** Says what is wrong with one value; an empty value means "use the default". */
export function fieldError(key: string, value: string): string | null {
  const field = byKey.get(key)
  if (!field) return `Unknown setting: ${key}`
  if (value === '') return null
  const bad = (why: string) => `${field.label}: ${why}`
  if (value.length > 2000 || /[\r\n]/.test(value)) return bad('one line of at most 2000 characters')
  if (field.type === 'bool') return value === 'true' || value === 'false' ? null : bad('on or off')
  if (field.type === 'int') {
    return /^\d+$/.test(value) && Number(value) >= (field.min ?? 0) && Number(value) <= (field.max ?? Infinity) ? null : bad(`a number from ${field.min} to ${field.max}`)
  }
  if (field.type === 'duration') return /^[1-9]\d*(s|m|h)$/.test(value) ? null : bad('a time such as 30m or 24h')
  if (field.type === 'choice') return field.options!.some(([option]) => option === value) ? null : bad('not one of the choices')
  if (/^GOTRUE_HOOK_.*_URI$/.test(key)) return /^(pg-functions:\/\/postgres\/\w+\/\w+|https:\/\/\S+)$/.test(value) ? null : bad('pg-functions://postgres/<schema>/<function> or https://…')
  if (/^GOTRUE_HOOK_.*_SECRETS$/.test(key)) return /^v1,whsec_[A-Za-z0-9+/=]{32,}$/.test(value) ? null : bad('v1,whsec_ followed by a base64 key')
  if (key === 'GOTRUE_SMS_TEST_OTP') return /^\d{6,15}:\d{6,10}(,\d{6,15}:\d{6,10})*$/.test(value) ? null : bad('number:code, digits only')
  return null
}

/** True when these changes set a limit that would be ignored without the header. */
export function needsAddressHeader(changes: Record<string, string | null>): boolean {
  return Object.entries(changes).some(([key, value]) => value !== null && /^GOTRUE_RATE_LIMIT_(?!HEADER$|EMAIL_SENT$|SMS_SENT$)/.test(key))
}

/** What the settings must satisfy together, given everything that will be in force. */
export function combinedError(env: Record<string, string>): string | null {
  if (env.GOTRUE_SECURITY_CAPTCHA_ENABLED === 'true' && !(env.GOTRUE_SECURITY_CAPTCHA_SECRET && env.GOTRUE_SECURITY_CAPTCHA_PROVIDER)) {
    return 'A CAPTCHA needs its provider and secret key'
  }
  for (const [id, label] of HOOKS) {
    if (env[`GOTRUE_HOOK_${id}_URI`]?.startsWith('https://') && !env[`GOTRUE_HOOK_${id}_SECRETS`]) return `${label}: an https hook needs a signing secret`
  }
  return null
}

const upstream = (key: string) => !key.startsWith('GOTRUE_')

/**
 * Passes each set setting to the `auth` service and takes the line away again when it is cleared:
 * an empty variable is not the same as none, and some of these will not start with one.
 */
export function wireAuthSettings(compose: string, changes: Record<string, string | null>): string {
  const service = compose.match(/^([ \t]*)auth:[ \t]*$/m)
  if (!service) throw new Error('The compose file has no auth service')
  const start = (service.index ?? 0) + service[0].length
  const end = compose.slice(start).match(new RegExp(`\\n${service[1]}\\S|\\n\\S`))
  const stop = end?.index === undefined ? compose.length : start + end.index
  let block = compose.slice(start, stop)
  const environment = block.match(/^([ \t]*)environment:[ \t]*$/m)
  if (!environment) throw new Error('The auth service has no environment block')
  for (const [key, value] of Object.entries(changes)) {
    if (upstream(key)) continue
    const present = new RegExp(`^[ \\t]*${key}:`, 'm').test(block)
    if (value === null) block = block.replace(new RegExp(`\\n[ \\t]*${key}: \\$\\{${key}\\}(?=\\n|$)`), '')
    else if (!present) {
      const at = (environment.index ?? 0) + environment[0].length
      block = `${block.slice(0, at)}\n${environment[1]}  ${key}: \${${key}}${block.slice(at)}`
    }
  }
  return compose.slice(0, start) + block + compose.slice(stop)
}
