import { NextRequest, NextResponse } from 'next/server'
import { recordAudit, requireProjectPermission } from '@/lib/access'
import { PitrError, discardKeptCopy, pitrStatus, restoreTo, setPitr } from '@/lib/pitr'
import { withProjectLock } from '@/lib/project-lock'

interface RouteContext {
  params: Promise<{ id: string }>
}

async function handle(
  request: NextRequest,
  { params }: RouteContext,
  permission: 'backup:read' | 'backup:create' | 'backup:restore' | 'backup:delete',
  work: (
    project: { id: string; slug: string; status: string; organizationId: string | null },
    user: { id: string; email: string }
  ) => Promise<unknown>
) {
  const { id } = await params
  try {
    const access = await requireProjectPermission(request, id, permission)
    if (access.response) return access.response
    return NextResponse.json(await work(access.project, access.session.user))
  } catch (error) {
    if (error instanceof PitrError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Point-in-time recovery error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export const GET = (request: NextRequest, context: RouteContext) =>
  handle(request, context, 'backup:read', (project) => pitrStatus(project.slug))

/** `{"enabled": true|false}` */
export const PUT = (request: NextRequest, context: RouteContext) =>
  handle(request, context, 'backup:create', async (project) => {
    const { enabled } = await request.json().catch(() => ({}))
    if (typeof enabled !== 'boolean') throw new PitrError('enabled must be true or false')
    if (project.status !== 'active') throw new PitrError('The project must be running', 409)
    await withProjectLock(project.id, () => setPitr(project.slug, enabled))
    return pitrStatus(project.slug)
  })

/** `{"time": "<ISO date and time>"}`: put the database back to that moment. */
export const POST = (request: NextRequest, context: RouteContext) =>
  handle(request, context, 'backup:restore', async (project, user) => {
    const { time } = await request.json().catch(() => ({}))
    if (typeof time !== 'string') throw new PitrError('Give a date and time')
    if (project.status !== 'active') throw new PitrError('The project must be running', 409)
    const done = await withProjectLock(project.id, () => restoreTo(project.slug, new Date(time)))
    await recordAudit({
      action: 'project.database.restore',
      organizationId: project.organizationId,
      actorId: user.id,
      actorEmail: user.email,
      targetType: 'project',
      targetId: project.id,
      metadata: done,
    })
    return done
  })

/** Remove the data directory the last restore kept. */
export const DELETE = (request: NextRequest, context: RouteContext) =>
  handle(request, context, 'backup:delete', async (project) => {
    await discardKeptCopy(project.slug)
    return pitrStatus(project.slug)
  })
