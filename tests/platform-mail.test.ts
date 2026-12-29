import { describe, expect, it } from 'vitest'

import { holdsPlatformAccount, pending, platformMailSettings, platformSmtpEnv, relaySmtpEnv } from '../src/lib/platform-smtp'

const platform = platformSmtpEnv({ PLATFORM_SMTP_HOST: 'smtp.p.test', PLATFORM_SMTP_PORT: '587', PLATFORM_SMTP_USER: 'u', PLATFORM_SMTP_PASS: 'secret', PLATFORM_SMTP_FROM: 'a@p.test' })!

const relay = relaySmtpEnv('p1', 'own-relay-password', platform)

describe('platform mail', () => {
  it('gives a project the relay and a password of its own, never the platform account', () => {
    expect(relay).toMatchObject({ SMTP_HOST: 'smbt-mail', SMTP_PORT: '2525', SMTP_USER: 'p1', SMTP_PASS: 'own-relay-password' })
    expect(Object.values(relay)).not.toContain('secret')
    expect(holdsPlatformAccount(platform, platform)).toBe(true)
    expect(holdsPlatformAccount(relay, platform)).toBe(false)
  })

  it('reaches members only, two an hour', () => {
    expect(platformMailSettings(relay, ['a@o.test', 'b@o.test'])).toEqual({
      PLATFORM_MAIL: 'members',
      GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES: 'a@o.test,b@o.test',
      GOTRUE_RATE_LIMIT_EMAIL_SENT: '2',
    })
  })

  it('never sends an empty list, which would mean anyone', () => {
    expect(platformMailSettings(relay, []).GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES).toBe('nobody@invalid.invalid')
  })

  it('leaves a project that had platform mail before the limit as it was', () => {
    expect(platformMailSettings({ ...relay, PLATFORM_MAIL: 'all' }, ['a@o.test'])).toEqual({})
  })

  it('lifts both limits for an own server, keeping an own hourly number', () => {
    const own = { ...relay, SMTP_HOST: 'mine.test', SMTP_PASS: 'mine' }
    expect(platformMailSettings({ ...own, GOTRUE_RATE_LIMIT_EMAIL_SENT: '2' }, [])).toEqual({
      PLATFORM_MAIL: null,
      GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES: null,
      GOTRUE_RATE_LIMIT_EMAIL_SENT: null,
    })
    expect(platformMailSettings({ ...own, GOTRUE_RATE_LIMIT_EMAIL_SENT: '100' }, [])).not.toHaveProperty('GOTRUE_RATE_LIMIT_EMAIL_SENT')
  })

  it('reports only what differs', () => {
    expect(pending({ A: '1' }, { A: '1', B: null, C: '2' })).toEqual({ C: '2' })
  })
})
