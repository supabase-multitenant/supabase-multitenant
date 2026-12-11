import { NextRequest, NextResponse } from 'next/server'

import { requireOrgPermission } from '@/lib/access'
import { auditLimit, toAuditView } from '@/lib/audit-view'
import { prisma } from '@/lib/db'

interface RouteContext {
  params: Promise<{ orgId: string }>
}

/**
 * GET: the organization's audit trail, newest first (#159, #142).
 * `?limit=` (1-200, default 50) and `?before=<ISO time>` page backwards.
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { orgId } = await params
  const auth = await requireOrgPermission(request, orgId, 'audit:read')
  if ('response' in auth && auth.response) return auth.response

  const limit = auditLimit(request.nextUrl.searchParams.get('limit'))
  const beforeRaw = request.nextUrl.searchParams.get('before')
  const before = beforeRaw ? new Date(beforeRaw) : null
  if (before && Number.isNaN(before.getTime())) {
    return NextResponse.json({ error: '`before` must be an ISO timestamp' }, { status: 400 })
  }

  const rows = await prisma.auditLog.findMany({
    where: { organizationId: orgId, ...(before ? { createdAt: { lt: before } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
  })
  const page = rows.slice(0, limit)
  return NextResponse.json({
    entries: page.map(toAuditView),
    next: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
  })
}
