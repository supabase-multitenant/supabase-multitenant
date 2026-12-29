import { withProjectLock } from '@/lib/project-lock'
import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { prisma } from '@/lib/db'
import { UpgradeError, upgradeProject } from '@/lib/upgrade'

/** The panel's version upgrade for a platform token: same checks, same way back. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requirePlatformAccess(request, 'admin')
    const { id } = await ctx.params
    const project = await prisma.project.findFirst({ where: { OR: [{ slug: id }, { id }] } })
    if (!project) return NextResponse.json({ error: 'No such project' }, { status: 404 })
    const body = await request.json().catch(() => ({}))
    const result = await withProjectLock(project.id, () => upgradeProject(project.slug, { images: body?.images, limits: body?.limits }))
    await prisma.auditLog
      .create({
        data: {
          action: 'project.upgrade',
          targetType: 'project',
          targetId: project.id,
          actorId: actor.userId,
          metadata: JSON.parse(JSON.stringify({ ...result, via: actor.kind })),
        },
      })
      .catch(() => undefined)
    return NextResponse.json(result, { status: result.ok ? 200 : 502 })
  } catch (error) {
    if (error instanceof UpgradeError) return NextResponse.json({ error: error.message }, { status: 409 })
    return apiTokenErrorResponse(error)
  }
}
