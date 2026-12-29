import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { readAuthUrls, saveAuthUrls } from '@/lib/auth-provider-settings'

interface RouteContext {
  params: Promise<{ id: string }>
}

/** The site URL and the redirect URLs a sign-in may return to. */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'env:read')
  if (auth.response) return auth.response
  return NextResponse.json(await readAuthUrls(id))
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'env:write')
  if (auth.response) return auth.response
  const body = (await request.json().catch(() => null)) as { siteUrl?: unknown; redirectUrls?: unknown } | null
  if (typeof body?.siteUrl !== 'string' || !Array.isArray(body.redirectUrls)) {
    return NextResponse.json({ error: 'Send {"siteUrl": "...", "redirectUrls": [...]}' }, { status: 400 })
  }
  const result = await saveAuthUrls(id, { siteUrl: body.siteUrl, redirectUrls: body.redirectUrls.map(String) })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  await recordAudit({
    action: 'project.auth_urls_write',
    organizationId: auth.project.organizationId,
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    targetType: 'project',
    targetId: id,
    metadata: { redirectUrls: result.urls.redirectUrls.length },
  })
  return NextResponse.json(result.urls)
}
