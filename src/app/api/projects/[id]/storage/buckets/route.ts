import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { BUCKET_NAME, TenantStorageError, storageFetch, storageTarget } from '@/lib/tenant-storage'

interface RouteContext {
  params: Promise<{ id: string }>
}

const fail = (error: unknown) =>
  error instanceof TenantStorageError
    ? NextResponse.json({ error: error.message }, { status: error.status })
    : NextResponse.json({ error: 'Internal server error' }, { status: 500 })

/** GET: the project's storage buckets (#156). */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if ('response' in auth && auth.response) return auth.response
  try {
    const upstream = await storageFetch(await storageTarget(id), '/bucket')
    const body = await upstream.json().catch(() => null)
    if (!upstream.ok) {
      return NextResponse.json(
        { error: (body && (body.message || body.error)) || `Storage answered ${upstream.status}` },
        { status: upstream.status === 404 || upstream.status >= 500 ? 502 : upstream.status }
      )
    }
    const buckets = (Array.isArray(body) ? body : []).map((b: Record<string, unknown>) => ({
      id: b.id,
      name: b.name,
      public: b.public,
      createdAt: b.created_at,
    }))
    return NextResponse.json({ buckets })
  } catch (error) {
    return fail(error)
  }
}

/** POST { name, public }: create a bucket. */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if ('response' in auth && auth.response) return auth.response
  const body = (await request.json().catch(() => ({}))) as { name?: unknown; public?: unknown }
  if (typeof body.name !== 'string' || !BUCKET_NAME.test(body.name)) {
    return NextResponse.json(
      { error: 'Bucket names are 2-63 lowercase letters, digits, ".", "_" or "-"' },
      { status: 400 }
    )
  }
  try {
    const upstream = await storageFetch(await storageTarget(id), '/bucket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: body.name, name: body.name, public: body.public === true }),
    })
    const out = await upstream.json().catch(() => ({}))
    if (!upstream.ok) {
      return NextResponse.json({ error: out.message || out.error || 'Bucket not created' }, { status: upstream.status })
    }
    await recordAudit({
      action: 'project.storage.bucket.create',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { bucket: body.name, public: body.public === true },
    })
    return NextResponse.json({ bucket: { name: body.name, public: body.public === true } }, { status: 201 })
  } catch (error) {
    return fail(error)
  }
}
