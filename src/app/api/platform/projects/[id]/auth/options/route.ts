import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { AuthOptionsError, readAuthOptions, saveAuthOptions } from '@/lib/auth-settings'
import { prisma } from '@/lib/db'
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
    if (write) {
      const values = (await request.json().catch(() => null))?.values
      await saveAuthOptions(project.id, values)
      await recordTokenAudit(actor, 'project.auth_settings_save', project.id, { keys: Object.keys(values ?? {}).join(' ') })
    }
    return NextResponse.json(await readAuthOptions(project.id))
  } catch (error) {
    if (error instanceof AuthOptionsError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}

export const GET = (request: NextRequest, ctx: RouteContext) => handle(request, ctx, false)
export const PUT = (request: NextRequest, ctx: RouteContext) => handle(request, ctx, true)
