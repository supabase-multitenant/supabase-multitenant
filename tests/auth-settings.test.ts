import { describe, expect, it } from 'vitest'

import { AUTH_FIELDS, combinedError, fieldError, rateLimitHeader, wireAuthSettings } from '../src/lib/auth-settings-fields'

const COMPOSE = `services:
  auth:
    environment:
      GOTRUE_DISABLE_SIGNUP: \${DISABLE_SIGNUP}
  rest:
    image: postgrest
`

describe('sign-in settings', () => {
  it('adds a line only for what is set, and takes it away when cleared', () => {
    const on = wireAuthSettings(COMPOSE, { GOTRUE_PASSWORD_MIN_LENGTH: '10', DISABLE_SIGNUP: 'true' })
    expect(on).toContain('      GOTRUE_PASSWORD_MIN_LENGTH: ${GOTRUE_PASSWORD_MIN_LENGTH}\n')
    expect(on).not.toContain('\n      DISABLE_SIGNUP:')
    expect(wireAuthSettings(on, { GOTRUE_PASSWORD_MIN_LENGTH: '12' })).toBe(on)
    expect(wireAuthSettings(on, { GOTRUE_PASSWORD_MIN_LENGTH: null })).toBe(COMPOSE)
  })

  it('refuses what the service would not start with', () => {
    expect(fieldError('GOTRUE_SESSIONS_TIMEBOX', '24h')).toBeNull()
    expect(fieldError('GOTRUE_SESSIONS_TIMEBOX', '1 day')).toMatch(/time/)
    expect(fieldError('GOTRUE_PASSWORD_MIN_LENGTH', '3')).toMatch(/6 to 72/)
    expect(fieldError('GOTRUE_HOOK_SEND_SMS_URI', 'http://x')).toMatch(/pg-functions/)
    expect(fieldError('SERVICE_ROLE_KEY', 'x')).toMatch(/Unknown/)
    expect(combinedError({ GOTRUE_SECURITY_CAPTCHA_ENABLED: 'true' })).toMatch(/secret/)
    expect(combinedError({ GOTRUE_HOOK_SEND_SMS_URI: 'https://h.test' })).toMatch(/signing secret/)
  })

  it('names the address header only when a per-address limit is set', () => {
    expect(rateLimitHeader({ GOTRUE_RATE_LIMIT_OTP: '5' })).toBe('X-Real-Ip')
    expect(rateLimitHeader({ GOTRUE_RATE_LIMIT_EMAIL_SENT: '5', GOTRUE_RATE_LIMIT_HEADER: 'X-Real-Ip' })).toBeNull()
  })

  it('has one field per setting', () => {
    expect(new Set(AUTH_FIELDS.map((field) => field.key)).size).toBe(AUTH_FIELDS.length)
  })
})
