import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { prisma } from '@/lib/db'
import { SchedulerError, enableScheduler, readScheduler } from '@/lib/scheduler-settings'
import { recordTokenAudit } from '@/lib/token-audit'

interface RouteContext {
  params: Promise<{ id: string }>
}

async function handle(request: NextRequest, { params }: RouteContext, write: boolean) {
  try {
    const actor = await requirePlatformAccess(request, write ? 'admin' : 'read')
    const { id } = await params
    const project = await prisma.project.findFirst({ where: { OR: [{ slug: id }, { id }] }, select: { id: true } })
    if (!project) return NextResponse.json({ error: 'No such project' }, { status: 404 })
    if (!write) return NextResponse.json(await readScheduler(project.id))
    const body = await request.json().catch(() => null)
    const state = await enableScheduler(project.id, { sendQueued: body?.sendQueued === true })
    await recordTokenAudit(actor, 'project.scheduler_enable', project.id, { dropped: state.dropped, sent: state.sent })
    return NextResponse.json(state)
  } catch (error) {
    if (error instanceof SchedulerError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}

export const GET = (request: NextRequest, ctx: RouteContext) => handle(request, ctx, false)
export const POST = (request: NextRequest, ctx: RouteContext) => handle(request, ctx, true)
