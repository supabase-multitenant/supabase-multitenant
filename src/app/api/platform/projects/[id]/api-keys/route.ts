import { NextRequest, NextResponse } from 'next/server'

import { ApiKeyError, enableApiKeys, readApiKeys, setOpaqueKey } from '@/lib/api-key-settings'
import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { prisma } from '@/lib/db'
import { recordTokenAudit } from '@/lib/token-audit'

interface RouteContext {
  params: Promise<{ id: string }>
}

async function handle(
  request: NextRequest,
  { params }: RouteContext,
  scope: 'read' | 'admin',
  run: (projectId: string) => Promise<unknown>,
  action?: string
) {
  try {
    const actor = await requirePlatformAccess(request, scope)
    const { id } = await params
    const project = await prisma.project.findFirst({ where: { OR: [{ slug: id }, { id }] }, select: { id: true } })
    if (!project) return NextResponse.json({ error: 'No such project' }, { status: 404 })
    const state = await run(project.id)
    if (action) await recordTokenAudit(actor, action, project.id, {})
    return NextResponse.json(state)
  } catch (error) {
    if (error instanceof ApiKeyError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}

const isKind = (kind: unknown): kind is 'publishable' | 'secret' => kind === 'publishable' || kind === 'secret'
const badKind = () => NextResponse.json({ error: 'kind is "publishable" or "secret"' }, { status: 400 })

export async function GET(request: NextRequest, ctx: RouteContext) {
  const reveal = request.nextUrl.searchParams.get('reveal') === '1'
  return handle(request, ctx, reveal ? 'admin' : 'read', (id) => readApiKeys(id, reveal))
}

export async function POST(request: NextRequest, ctx: RouteContext) {
  const { kind } = await request.json().catch(() => ({}))
  if (kind === undefined) return handle(request, ctx, 'admin', enableApiKeys, 'project.api_keys_enable')
  if (!isKind(kind)) return badKind()
  return handle(request, ctx, 'admin', (id) => setOpaqueKey(id, kind), 'project.api_key_replace')
}

export async function DELETE(request: NextRequest, ctx: RouteContext) {
  const kind = request.nextUrl.searchParams.get('kind')
  if (!isKind(kind)) return badKind()
  return handle(request, ctx, 'admin', (id) => setOpaqueKey(id, kind, true), 'project.api_key_remove')
}
