import { describe, expect, it } from 'vitest'

import { auditLimit, redactMetadata, toAuditView } from '../src/lib/audit-view'

describe('audit viewer (#159, #142)', () => {
  it('redacts anything that looks like a credential, at any depth', () => {
    expect(
      redactMetadata({ keys: ['ANON_KEY'], SMTP_PASS: 'x', nested: { apiKey: 'y', name: 'ok' }, token: 3 })
    ).toEqual({ keys: ['ANON_KEY'], SMTP_PASS: '[redacted]', nested: { apiKey: '[redacted]', name: 'ok' }, token: '[redacted]' })
  })
  it('keeps ordinary metadata untouched', () => {
    expect(redactMetadata({ bucket: 'b', size: 3, added: ['realtime'] })).toEqual({ bucket: 'b', size: 3, added: ['realtime'] })
  })
  it('shapes a row for the viewer, falling back to the actor id', () => {
    const v = toAuditView({
      id: '1', createdAt: new Date('2026-12-11T00:00:00Z'), action: 'project.delete', actorEmail: null,
      actorId: 'u1', targetType: 'project', targetId: 'p1', metadata: { password: 'p' },
    })
    expect(v).toMatchObject({ actor: 'u1', at: '2026-12-11T00:00:00.000Z', metadata: { password: '[redacted]' } })
  })
  it('bounds the page size', () => {
    expect(auditLimit(null)).toBe(50)
    expect(auditLimit('9999')).toBe(200)
    expect(auditLimit('0')).toBe(1)
    expect(auditLimit('abc')).toBe(50)
  })
})
