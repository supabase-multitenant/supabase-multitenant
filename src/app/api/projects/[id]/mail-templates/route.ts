import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { MailTemplateError, readMailTemplates, setMailTemplate } from '@/lib/mail-templates'

interface RouteContext {
  params: Promise<{ id: string }>
}

const fail = (error: unknown) => {
  if (error instanceof MailTemplateError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('Mail templates:', error)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if (auth.response) return auth.response
  return readMailTemplates(id).then((found) => NextResponse.json(found), fail)
}

/** PUT `{kind, subject, body}`; an empty subject or body puts the default back. */
export async function PUT(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:update')
  if (auth.response) return auth.response
  try {
    const input = (await request.json().catch(() => null)) ?? {}
    await setMailTemplate(id, String(input.kind), input)
    await recordAudit({
      action: 'project.mail_template_save',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { kind: String(input.kind) },
    })
    return NextResponse.json(await readMailTemplates(id))
  } catch (error) {
    return fail(error)
  }
}
