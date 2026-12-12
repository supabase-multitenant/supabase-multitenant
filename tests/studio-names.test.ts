import { describe, expect, it } from 'vitest'

import { envSafeName, studioNameBackfill, studioNameEnv } from '../src/lib/studio-names'

describe('Studio display names', () => {
  it('uses the project and organization names', () => {
    expect(studioNameEnv('Project101_of_org202', 'org202')).toEqual({
      STUDIO_DEFAULT_PROJECT: 'Project101_of_org202',
      STUDIO_DEFAULT_ORGANIZATION: 'org202',
    })
  })
  it('keeps names safe for .env and compose', () => {
    expect(envSafeName('a\n$b"c#d', 'x')).toBe('a b c d')
    expect(envSafeName('  ', 'x')).toBe('x')
  })
  it('backfills only generic defaults, never a name the owner set', () => {
    expect(
      studioNameBackfill(
        { STUDIO_DEFAULT_PROJECT: 'Default Project', STUDIO_DEFAULT_ORGANIZATION: 'Mine' },
        'shop',
        'acme'
      )
    ).toEqual({ STUDIO_DEFAULT_PROJECT: 'shop' })
  })
  it('is a no-op once applied, and leaves an org-less project on the default org', () => {
    const env = { STUDIO_DEFAULT_PROJECT: 'shop', STUDIO_DEFAULT_ORGANIZATION: 'Default Organization' }
    expect(studioNameBackfill(env, 'shop', null)).toEqual({})
  })
})
