import { describe, expect, it } from 'vitest'

import { mustDropPlatformPassword, platformSmtpEnv } from '../src/lib/platform-smtp'

const platform = platformSmtpEnv({ PLATFORM_SMTP_HOST: 'smtp.p.test', PLATFORM_SMTP_PORT: '587', PLATFORM_SMTP_USER: 'u', PLATFORM_SMTP_PASS: 'secret', PLATFORM_SMTP_FROM: 'a@p.test' })!

describe('the platform mail password', () => {
  it('stays only while the server is the platform server', () => {
    expect(mustDropPlatformPassword(platform, platform)).toBe(false)
    expect(mustDropPlatformPassword({ ...platform, SMTP_ADMIN_EMAIL: 'x@y.test' }, platform)).toBe(false)
    for (const change of [{ SMTP_HOST: 'evil.test' }, { SMTP_PORT: '2525' }, { SMTP_USER: 'other' }]) {
      expect(mustDropPlatformPassword({ ...platform, ...change }, platform)).toBe(true)
    }
  })

  it('leaves an own password alone', () => {
    expect(mustDropPlatformPassword({ ...platform, SMTP_HOST: 'mine.test', SMTP_PASS: 'mine' }, platform)).toBe(false)
  })
})
