import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const create = vi.fn(async (_args: unknown) => ({}))

vi.mock('@/lib/db', () => ({ prisma: { auditLog: { create }, project: { findFirst: async () => ({ id: 'p1' }) } } }))
vi.mock('@/lib/api-tokens', () => ({
  requirePlatformAccess: async () => ({ userId: 'u1', kind: 'token' }),
  apiTokenErrorResponse: () => new Response(null, { status: 500 }),
}))
vi.mock('@/lib/custom-providers', () => ({
  CustomProviderError: class extends Error {},
  listCustomProviders: vi.fn(),
  createCustomProvider: async () => ({ identifier: 'custom:acme' }),
  updateCustomProvider: async () => ({ identifier: 'custom:acme' }),
  deleteCustomProvider: async () => undefined,
}))
vi.mock('@/lib/auth-provider-settings', () => ({
  readAuthUrls: vi.fn(),
  saveAuthUrls: async () => ({ ok: true, urls: { siteUrl: 'https://a.test', redirectUrls: [] } }),
}))

const ctx = { params: Promise.resolve({ id: 'p1' }) }
const request = (method: string, body?: unknown) =>
  new NextRequest('https://panel.test/x?identifier=custom:acme', { method, body: body ? JSON.stringify(body) : undefined })

describe('token routes leave an audit row', () => {
  beforeEach(() => create.mockClear())

  it('for adding, editing and removing a custom provider', async () => {
    const route = await import('../src/app/api/platform/projects/[id]/auth/custom-providers/route')
    await route.POST(request('POST', { clientSecret: 'very-secret' }), ctx)
    await route.PATCH(request('PATCH', { clientSecret: 'very-secret' }), ctx)
    await route.DELETE(request('DELETE'), ctx)
    const rows = create.mock.calls.map(([args]) => (args as { data: { action: string; metadata: object } }).data)
    expect(rows.map((r) => r.action)).toEqual(
      ['create', 'update', 'delete'].map((verb) => `project.custom_provider_${verb}`)
    )
    expect(rows[0].metadata).toEqual({ identifier: 'custom:acme', via: 'token' })
    expect(JSON.stringify(rows)).not.toContain('very-secret')
  })

  it('for saving the URLs', async () => {
    const route = await import('../src/app/api/platform/projects/[id]/auth/urls/route')
    await route.POST(request('POST', { siteUrl: 'https://a.test', redirectUrls: [] }), ctx)
    expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'project.auth_urls_write', actorId: 'u1' }) })
  })
})
