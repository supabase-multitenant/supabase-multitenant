import { describe, expect, it } from 'vitest'

import { pending, platformMailSettings, platformSmtpEnv } from '../src/lib/platform-smtp'

const platform = platformSmtpEnv({ PLATFORM_SMTP_HOST: 'smtp.p.test', PLATFORM_SMTP_PORT: '587', PLATFORM_SMTP_USER: 'u', PLATFORM_SMTP_PASS: 'secret', PLATFORM_SMTP_FROM: 'a@p.test' })!

describe('platform mail', () => {
  it('reaches members only, two an hour', () => {
    expect(platformMailSettings(platform, ['a@o.test', 'b@o.test'], platform)).toEqual({
      PLATFORM_MAIL: 'members',
      GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES: 'a@o.test,b@o.test',
      GOTRUE_RATE_LIMIT_EMAIL_SENT: '2',
    })
  })

  it('never sends an empty list, which would mean anyone', () => {
    expect(platformMailSettings(platform, [], platform).GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES).toBe('nobody@invalid.invalid')
  })

  it('lifts both limits for an own server, keeping an own hourly number', () => {
    const own = { ...platform, SMTP_HOST: 'mine.test', SMTP_PASS: 'mine' }
    expect(platformMailSettings({ ...own, GOTRUE_RATE_LIMIT_EMAIL_SENT: '2' }, [], platform)).toEqual({
      PLATFORM_MAIL: null,
      GOTRUE_EXTERNAL_EMAIL_AUTHORIZED_ADDRESSES: null,
      GOTRUE_RATE_LIMIT_EMAIL_SENT: null,
    })
    expect(platformMailSettings({ ...own, GOTRUE_RATE_LIMIT_EMAIL_SENT: '100' }, [], platform)).not.toHaveProperty('GOTRUE_RATE_LIMIT_EMAIL_SENT')
  })

  it('reports only what differs', () => {
    expect(pending({ A: '1' }, { A: '1', B: null, C: '2' })).toEqual({ C: '2' })
  })
})
