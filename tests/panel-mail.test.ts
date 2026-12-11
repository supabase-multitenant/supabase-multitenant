import { describe, expect, it } from 'vitest'

import { panelMailConfig, panelMailConfigured } from '@/lib/panel-mail'

/** The configuration contract for #155/#138: complete or null, and 465 means implicit TLS. */
describe('panelMailConfig', () => {
  const base = {
    PLATFORM_SMTP_HOST: 'smtp.resend.com',
    PLATFORM_SMTP_PORT: '465',
    PLATFORM_SMTP_USER: 'resend',
    PLATFORM_SMTP_PASS: 'secret',
    PLATFORM_SMTP_FROM: 'no-reply@example.com',
  }

  it('builds a secure transport for port 465', () => {
    const config = panelMailConfig(base)
    expect(config).toMatchObject({ host: 'smtp.resend.com', port: 465, secure: true, user: 'resend' })
    expect(panelMailConfigured(base)).toBe(true)
  })

  it('does not use implicit TLS on 587', () => {
    const config = panelMailConfig({ ...base, PLATFORM_SMTP_PORT: '587' })
    expect(config?.secure).toBe(false)
  })

  it('refuses a half-set configuration instead of sending into the void', () => {
    expect(panelMailConfig({ ...base, PLATFORM_SMTP_PASS: '' })).toBeNull()
    expect(panelMailConfig({ ...base, PLATFORM_SMTP_FROM: 'nope' })).toBeNull()
    expect(panelMailConfig({})).toBeNull()
  })
})
