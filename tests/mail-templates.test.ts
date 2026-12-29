import { describe, expect, it } from 'vitest'

import { ensureMailTemplateEnv, templateError } from '../src/lib/mail-template-kinds'

const COMPOSE = `services:
  auth:
    image: gotrue
    environment:
      A: 1
  rest:
    image: postgrest
`

describe('mail templates', () => {
  it('passes the settings to auth only, once', () => {
    const wired = ensureMailTemplateEnv(COMPOSE)
    expect(wired).toContain('      GOTRUE_MAILER_TEMPLATES_RECOVERY: ${GOTRUE_MAILER_TEMPLATES_RECOVERY:-}\n')
    expect(wired.indexOf('GOTRUE_MAILER_SUBJECTS_INVITE')).toBeLessThan(wired.indexOf('  rest:'))
    expect(ensureMailTemplateEnv(wired)).toBe(wired)
  })

  it('names a mistake the service would swallow', () => {
    expect(templateError('Hi {{ .Email }}', '<a href="{{ .ConfirmationURL }}">ok</a>')).toBeNull()
    expect(templateError('', '<a href="{{ .ConfirmationURL }">broken</a>')).toMatch(/body/)
    expect(templateError('two\nlines', '')).toMatch(/subject/)
  })
})
