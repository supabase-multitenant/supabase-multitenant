import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { SchedulerError, enableScheduler, readScheduler } from '@/lib/scheduler-settings'

interface RouteContext {
  params: Promise<{ id: string }>
}

const fail = (error: unknown) => {
  if (error instanceof SchedulerError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('Scheduled jobs:', error)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if (auth.response) return auth.response
  return readScheduler(id).then((state) => NextResponse.json(state), fail)
}

/** POST: turn scheduled jobs on. The database restarts. `{sendQueued: true}` sends waiting calls instead of dropping them. */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if (auth.response) return auth.response
  try {
    const body = await request.json().catch(() => null)
    const state = await enableScheduler(id, { sendQueued: body?.sendQueued === true })
    await recordAudit({
      action: 'project.scheduler_enable',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { dropped: state.dropped, sent: state.sent },
    })
    return NextResponse.json(state)
  } catch (error) {
    return fail(error)
  }
}
