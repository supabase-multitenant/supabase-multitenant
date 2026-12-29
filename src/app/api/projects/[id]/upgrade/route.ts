import { withProjectLock } from '@/lib/project-lock'
import { NextRequest, NextResponse } from 'next/server'
import { recordAudit, requirePanelOwner } from '@/lib/access'
import { prisma } from '@/lib/db'
import { UpgradeError, upgradeProject } from '@/lib/upgrade'

/**
 * POST: move a project to the core's image versions, going back by itself if a service does not
 * come up healthy. Body (all optional): `{ "images": { "rest": "postgrest/postgrest:v14.17" },
 * "limits": false }`. Panel owner only.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const owner = await requirePanelOwner(request)
  if (owner.response) return owner.response

  const { id } = await ctx.params
  const project = await prisma.project.findUnique({ where: { id } })
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 })
  const body = await request.json().catch(() => ({}))

  try {
    const result = await withProjectLock(project.id, () => upgradeProject(project.slug, { images: body?.images, limits: body?.limits }))
    await recordAudit({
      action: 'project.upgrade',
      organizationId: project.organizationId,
      targetType: 'project',
      targetId: id,
      metadata: { ...result },
    })
    return NextResponse.json(result, { status: result.ok ? 200 : 502 })
  } catch (error) {
    if (error instanceof UpgradeError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error(`upgrade ${project.slug}:`, error)
    return NextResponse.json({ error: 'The upgrade failed; see the panel log' }, { status: 500 })
  }
}
