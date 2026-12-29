import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { AuthOptionsError, readAuthOptions, saveAuthOptions } from '@/lib/auth-settings'

interface RouteContext {
  params: Promise<{ id: string }>
}

const fail = (error: unknown) => {
  if (error instanceof AuthOptionsError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('Auth settings:', error)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if (auth.response) return auth.response
  return readAuthOptions(id).then((found) => NextResponse.json(found), fail)
}

/** PUT `{values: {NAME: value}}` with the changed settings only. */
export async function PUT(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:update')
  if (auth.response) return auth.response
  try {
    const values = (await request.json().catch(() => null))?.values
    await saveAuthOptions(id, values)
    await recordAudit({
      // Names only — never the values.
      action: 'project.auth_settings_save',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { keys: Object.keys(values ?? {}) },
    })
    return NextResponse.json(await readAuthOptions(id))
  } catch (error) {
    return fail(error)
  }
}
