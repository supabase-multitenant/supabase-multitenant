import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import {
  CustomProviderError,
  createCustomProvider,
  deleteCustomProvider,
  listCustomProviders,
  updateCustomProvider,
} from '@/lib/custom-providers'

interface RouteContext {
  params: Promise<{ id: string }>
}

const fail = (error: unknown) =>
  error instanceof CustomProviderError
    ? NextResponse.json({ error: error.message }, { status: error.status })
    : NextResponse.json({ error: 'Internal server error' }, { status: 500 })

/** Custom OAuth 2.0 and OIDC providers of a project. Secrets go in and never come back. */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'env:read')
  if (auth.response) return auth.response
  try {
    return NextResponse.json(await listCustomProviders(id))
  } catch (error) {
    return fail(error)
  }
}

async function write(request: NextRequest, id: string) {
  const auth = await requireProjectPermission(request, id, 'env:write')
  if (auth.response) return { response: auth.response }
  const audit = (action: string, identifier: string) =>
    recordAudit({
      action,
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { identifier },
    })
  return { audit }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const allowed = await write(request, id)
  if (allowed.response) return allowed.response
  try {
    const provider = await createCustomProvider(id, await request.json().catch(() => ({})))
    await allowed.audit('project.custom_provider_create', String(provider.identifier))
    return NextResponse.json({ provider }, { status: 201 })
  } catch (error) {
    return fail(error)
  }
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const allowed = await write(request, id)
  if (allowed.response) return allowed.response
  const identifier = request.nextUrl.searchParams.get('identifier') ?? ''
  try {
    const provider = await updateCustomProvider(id, identifier, await request.json().catch(() => ({})))
    await allowed.audit('project.custom_provider_update', identifier)
    return NextResponse.json({ provider })
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const allowed = await write(request, id)
  if (allowed.response) return allowed.response
  const identifier = request.nextUrl.searchParams.get('identifier') ?? ''
  try {
    await deleteCustomProvider(id, identifier)
    await allowed.audit('project.custom_provider_delete', identifier)
    return NextResponse.json({ deleted: identifier })
  } catch (error) {
    return fail(error)
  }
}
