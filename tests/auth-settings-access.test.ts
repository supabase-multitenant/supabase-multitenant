import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

// A member whose custom role may rename and describe the project, and nothing about its secrets.
vi.mock('../src/lib/db', () => ({
  prisma: {
    project: { findUnique: async () => ({ id: 'p', slug: 'p', name: 'p', status: 'active', organizationId: 'o', ownerId: 'x' }) },
    organization: { findUnique: async () => ({ id: 'o', ownerId: 'x' }) },
    organizationMember: {
      findUnique: async () => ({
        role: 'viewer',
        customRoleId: 'r',
        customRole: { id: 'r', name: 'editor', permissions: ['project:read', 'project:update'] },
      }),
    },
  },
}))
vi.mock('../src/lib/api-auth', () => ({
  getSession: async () => ({ user: { id: 'u', email: 'u@example.test' } }),
  unauthorized: () => new Response(null, { status: 401 }),
  notFound: () => new Response(null, { status: 404 }),
}))

const params = { params: Promise.resolve({ id: 'p' }) }
const request = (method: string) => new NextRequest('http://panel.test/x', { method, ...(method === 'PUT' ? { body: '{}' } : {}) })

describe('sign-in settings and mails need the permission the secrets screens need', () => {
  it.each(['auth-options', 'mail-templates'])('%s refuses a role with only project:update', async (screen) => {
    const route = await import(`../src/app/api/projects/[id]/${screen}/route.ts`)
    for (const [method, handler] of [['GET', route.GET], ['PUT', route.PUT]] as const) {
      const response = await handler(request(method), params)
      expect(response.status).toBe(403)
      expect((await response.json()).detail).toContain(method === 'PUT' ? 'env:write' : 'env:read')
    }
  })
})
