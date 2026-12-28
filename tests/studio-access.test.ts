import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  project: { findUnique: vi.fn() },
  organization: { findUnique: vi.fn() },
  organizationMember: { findUnique: vi.fn() },
}))
vi.mock('@/lib/db', () => ({ prisma: db }))
vi.mock('@/lib/api-auth', () => ({ getSession: vi.fn(), unauthorized: vi.fn(), notFound: vi.fn() }))

import { canOpenStudio } from '@/lib/studio-access'

describe('who may open a project’s Studio', () => {
  beforeEach(() => {
    db.user.findUnique.mockResolvedValue({ disabled: false })
    db.project.findUnique.mockResolvedValue({ ownerId: 'o', organizationId: 'org' })
    db.organization.findUnique.mockResolvedValue({ id: 'org', ownerId: 'o' })
    db.organizationMember.findUnique.mockResolvedValue(null)
  })

  it('refuses a signed-in user from outside the organization', async () => {
    expect(await canOpenStudio('stranger', 'alpha')).toBe(false)
  })

  it('needs the right to run SQL, so a viewer is refused', async () => {
    db.organizationMember.findUnique.mockResolvedValue({ role: 'viewer', customRole: null })
    expect(await canOpenStudio('v', 'alpha')).toBe(false)
    db.organizationMember.findUnique.mockResolvedValue({ role: 'developer', customRole: null })
    expect(await canOpenStudio('d', 'alpha')).toBe(true)
  })

  it('refuses a disabled account, and an unknown project', async () => {
    db.user.findUnique.mockResolvedValue({ disabled: true })
    expect(await canOpenStudio('o', 'alpha')).toBe(false)
    db.user.findUnique.mockResolvedValue({ disabled: false })
    db.project.findUnique.mockResolvedValue(null)
    expect(await canOpenStudio('o', 'alpha')).toBe(false)
  })
})
