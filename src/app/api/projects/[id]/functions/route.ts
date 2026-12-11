import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import { EdgeFunctionError, deployFunction, listFunctions, restartFunctionsRuntime } from '@/lib/edge-functions'

interface RouteContext {
  params: Promise<{ id: string }>
}

function failure(error: unknown) {
  if (error instanceof EdgeFunctionError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  console.error('Edge functions error:', error)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

/** GET: the project's deployed edge functions (#149). */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if ('response' in auth && auth.response) return auth.response
  try {
    return NextResponse.json({ functions: await listFunctions(auth.project.slug) })
  } catch (error) {
    return failure(error)
  }
}

/** POST { name, source }: create or replace a function. Served at /functions/v1/<name> at once. */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if ('response' in auth && auth.response) return auth.response

  let body: { name?: unknown; source?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  try {
    const fn = await deployFunction(auth.project.slug, body.name as string, body.source)
    // A replaced function may still be held by a running worker; drop them so the new code serves.
    if (fn.replaced) await restartFunctionsRuntime(auth.project.slug)
    await recordAudit({
      action: 'project.function.deploy',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { name: fn.name, sizeBytes: fn.sizeBytes },
    })
    return NextResponse.json({ function: fn }, { status: 201 })
  } catch (error) {
    return failure(error)
  }
}
