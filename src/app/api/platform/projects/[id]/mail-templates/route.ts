import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { prisma } from '@/lib/db'
import { MailTemplateError, readMailTemplates, setMailTemplate } from '@/lib/mail-templates'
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
      const input = (await request.json().catch(() => null)) ?? {}
      await setMailTemplate(project.id, String(input.kind), input)
      await recordTokenAudit(actor, 'project.mail_template_save', project.id, { kind: String(input.kind) })
    }
    return NextResponse.json(await readMailTemplates(project.id))
  } catch (error) {
    if (error instanceof MailTemplateError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}

export const GET = (request: NextRequest, ctx: RouteContext) => handle(request, ctx, false)
export const PUT = (request: NextRequest, ctx: RouteContext) => handle(request, ctx, true)
