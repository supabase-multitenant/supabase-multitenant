import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import {
  BUCKET_NAME,
  TenantStorageError,
  publicObjectUrl,
  storageFetch,
  storageTarget,
} from '@/lib/tenant-storage'

interface RouteContext {
  params: Promise<{ id: string }>
}

const MAX_UPLOAD = 50 * 1024 * 1024

/** GET ?bucket=: list objects at the bucket root. */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if ('response' in auth && auth.response) return auth.response
  const bucket = request.nextUrl.searchParams.get('bucket') ?? ''
  if (!BUCKET_NAME.test(bucket)) return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 })
  try {
    const target = await storageTarget(id)
    const upstream = await storageFetch(target, `/object/list/${encodeURIComponent(bucket)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: '', limit: 100, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
    })
    const out = await upstream.json().catch(() => [])
    if (!upstream.ok) return NextResponse.json({ error: out.message || 'List failed' }, { status: upstream.status })
    return NextResponse.json({
      objects: (out as Array<Record<string, unknown>>)
        .filter((o) => o.id)
        .map((o) => ({
          name: o.name,
          size: (o.metadata as Record<string, unknown> | undefined)?.size ?? null,
          updatedAt: o.updated_at,
          publicUrl: publicObjectUrl(target.apiUrl, bucket, String(o.name)),
        })),
    })
  } catch (error) {
    if (error instanceof TenantStorageError) return NextResponse.json({ error: error.message }, { status: error.status })
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** POST multipart (bucket, file[, path]): upload (upsert) one object. */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if ('response' in auth && auth.response) return auth.response

  const form = await request.formData().catch(() => null)
  const bucket = String(form?.get('bucket') ?? '')
  const file = form?.get('file')
  if (!BUCKET_NAME.test(bucket)) return NextResponse.json({ error: 'Invalid bucket' }, { status: 400 })
  if (!(file instanceof File)) return NextResponse.json({ error: 'Send a `file` field' }, { status: 400 })
  if (file.size > MAX_UPLOAD) return NextResponse.json({ error: 'File is larger than 50 MB' }, { status: 413 })
  const objectPath = String(form?.get('path') || file.name).replace(/^\/+/, '')
  if (!objectPath || objectPath.includes('..')) {
    return NextResponse.json({ error: 'Invalid object path' }, { status: 400 })
  }

  try {
    const target = await storageTarget(id)
    const upstream = await storageFetch(
      target,
      `/object/${encodeURIComponent(bucket)}/${objectPath.split('/').map(encodeURIComponent).join('/')}`,
      {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' },
        body: Buffer.from(await file.arrayBuffer()),
      }
    )
    const out = await upstream.json().catch(() => ({}))
    if (!upstream.ok) return NextResponse.json({ error: out.message || out.error || 'Upload failed' }, { status: upstream.status })
    await recordAudit({
      action: 'project.storage.object.upload',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { bucket, path: objectPath, size: file.size },
    })
    return NextResponse.json(
      { path: objectPath, size: file.size, publicUrl: publicObjectUrl(target.apiUrl, bucket, objectPath) },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof TenantStorageError) return NextResponse.json({ error: error.message }, { status: error.status })
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
