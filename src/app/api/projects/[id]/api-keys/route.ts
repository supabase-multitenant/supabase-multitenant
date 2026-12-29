import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { ApiKeyError, enableApiKeys, readApiKeys, setOpaqueKey } from '@/lib/api-key-settings'

interface RouteContext {
  params: Promise<{ id: string }>
}

const fail = (error: unknown) => {
  if (error instanceof ApiKeyError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('API keys:', error)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

/** GET: the publishable key, and the secret one masked unless `?reveal=1`. */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const reveal = request.nextUrl.searchParams.get('reveal') === '1'
  const auth = await requireProjectPermission(request, id, reveal ? 'env:write' : 'env:read')
  if (auth.response) return auth.response
  try {
    return NextResponse.json(await readApiKeys(id, reveal))
  } catch (error) {
    return fail(error)
  }
}

async function write(request: NextRequest, id: string, action: string, run: () => Promise<unknown>, what: string) {
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if (auth.response) return auth.response
  try {
    const state = await run()
    await recordAudit({
      action,
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { what },
    })
    return NextResponse.json(state)
  } catch (error) {
    return fail(error)
  }
}

/** POST `{}` turns the new keys on; `{ "kind": "publishable" | "secret" }` replaces that key. */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const { kind } = await request.json().catch(() => ({}))
  if (kind === 'publishable' || kind === 'secret') {
    return write(request, id, 'project.api_key_replace', () => setOpaqueKey(id, kind), kind)
  }
  if (kind !== undefined) return NextResponse.json({ error: 'kind is "publishable" or "secret"' }, { status: 400 })
  return write(request, id, 'project.api_keys_enable', () => enableApiKeys(id), 'signing keys and API keys')
}

/** DELETE `?kind=`: revokes that key. */
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const kind = request.nextUrl.searchParams.get('kind')
  if (kind !== 'publishable' && kind !== 'secret') return NextResponse.json({ error: 'kind is "publishable" or "secret"' }, { status: 400 })
  return write(request, id, 'project.api_key_remove', () => setOpaqueKey(id, kind, true), kind)
}
