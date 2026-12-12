import { describe, expect, it } from 'vitest'

import { MAX_DISPLAY_NAME_LENGTH, normalizeDisplayName } from '../src/lib/account'

describe('display names', () => {
  it('trims the edges and collapses internal runs of whitespace', () => {
    expect(normalizeDisplayName('  Ada   Lovelace ')).toEqual({ ok: true, value: 'Ada Lovelace' })
    expect(normalizeDisplayName('Ada\nLovelace')).toEqual({ ok: true, value: 'Ada Lovelace' })
  })

  it('treats a blank name as no name, not as an error', () => {
    expect(normalizeDisplayName('')).toEqual({ ok: true, value: null })
    expect(normalizeDisplayName('   \t\n')).toEqual({ ok: true, value: null })
  })

  it('refuses a name that is too long', () => {
    const tooLong = 'a'.repeat(MAX_DISPLAY_NAME_LENGTH + 1)
    expect(normalizeDisplayName(tooLong).ok).toBe(false)
    expect(normalizeDisplayName('a'.repeat(MAX_DISPLAY_NAME_LENGTH))).toEqual({
      ok: true,
      value: 'a'.repeat(MAX_DISPLAY_NAME_LENGTH),
    })
  })

  it('refuses values that are not text', () => {
    expect(normalizeDisplayName(undefined).ok).toBe(false)
    expect(normalizeDisplayName(null).ok).toBe(false)
    expect(normalizeDisplayName(42).ok).toBe(false)
    expect(normalizeDisplayName({ name: 'Ada' }).ok).toBe(false)
  })
})
