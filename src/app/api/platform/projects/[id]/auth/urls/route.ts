import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { readAuthUrls, saveAuthUrls } from '@/lib/auth-provider-settings'
import { prisma } from '@/lib/db'
import { recordTokenAudit } from '@/lib/token-audit'

interface RouteContext {
  params: Promise<{ id: string }>
}

async function projectId(idOrSlug: string): Promise<string | null> {
  const found = await prisma.project.findFirst({ where: { OR: [{ slug: idOrSlug }, { id: idOrSlug }] }, select: { id: true } })
  return found?.id ?? null
}

const missing = () => NextResponse.json({ error: 'No such project' }, { status: 404 })

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    await requirePlatformAccess(request, 'read')
    const id = await projectId((await params).id)
    return id ? NextResponse.json(await readAuthUrls(id)) : missing()
  } catch (error) {
    return apiTokenErrorResponse(error)
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const actor = await requirePlatformAccess(request, 'admin')
    const id = await projectId((await params).id)
    if (!id) return missing()
    const body = (await request.json().catch(() => null)) as { siteUrl?: unknown; redirectUrls?: unknown } | null
    if (typeof body?.siteUrl !== 'string' || !Array.isArray(body.redirectUrls)) {
      return NextResponse.json({ error: 'Send {"siteUrl": "...", "redirectUrls": [...]}' }, { status: 400 })
    }
    const result = await saveAuthUrls(id, { siteUrl: body.siteUrl, redirectUrls: body.redirectUrls.map(String) })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    await recordTokenAudit(actor, 'project.auth_urls_write', id, { redirectUrls: result.urls.redirectUrls.length })
    return NextResponse.json(result.urls)
  } catch (error) {
    return apiTokenErrorResponse(error)
  }
}
