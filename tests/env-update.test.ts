import { describe, expect, it } from 'vitest'

import { planEnvUpdate, planEnvWrite } from '@/lib/env-update'

/**
 * #163 follow-up: the env editor sends only the keys it loaded from the database. A project's
 * `.env` also holds keys written by repairs and migrations (GLOBAL_S3_BUCKET, platform SMTP), and
 * those must survive an edit. A key the editor did load and dropped is an explicit removal.
 */
describe('planEnvUpdate', () => {
  it('keeps file-only keys out of the plan, so a merge leaves them alone', () => {
    const plan = planEnvUpdate(['POSTGRES_PASSWORD'], { POSTGRES_PASSWORD: 'new' })

    expect(plan.removals).toEqual([])
    expect(plan.fileEntries).toEqual({ POSTGRES_PASSWORD: 'new' })
    // A key that was never in the database (GLOBAL_S3_BUCKET here) is simply not named.
    expect(plan.fileEntries).not.toHaveProperty('GLOBAL_S3_BUCKET')
  })

  it('removes a key the database knew and the body dropped', () => {
    const plan = planEnvUpdate(['OLD_SETTING', 'POSTGRES_PASSWORD'], { POSTGRES_PASSWORD: 'new' })

    expect(plan.removals).toEqual(['OLD_SETTING'])
    expect(plan.fileEntries).toEqual({ POSTGRES_PASSWORD: 'new', OLD_SETTING: null })
  })

  it('treats an empty-string value as present, not as a removal', () => {
    const plan = planEnvUpdate(['SMTP_HOST'], { SMTP_HOST: '' })

    expect(plan.removals).toEqual([])
    expect(plan.fileEntries).toEqual({ SMTP_HOST: '' })
  })
})

describe('planEnvWrite', () => {
  it('a partial writer merges: the keys it did not send are not removals', () => {
    const plan = planEnvWrite(['POSTGRES_HOST', 'POSTGRES_PASSWORD'], { JWT_SECRET: 'new' })
    expect(plan.removals).toEqual([])
    expect(plan.fileEntries).toEqual({ JWT_SECRET: 'new' })
  })

  it('a full-set editor save removes the keys it left out', () => {
    const plan = planEnvWrite(['POSTGRES_HOST', 'OLD'], { POSTGRES_HOST: 'db' }, true)
    expect(plan.removals).toEqual(['OLD'])
    expect(plan.fileEntries).toEqual({ POSTGRES_HOST: 'db', OLD: null })
  })
})
