import { NextRequest, NextResponse } from 'next/server'

import { recordAudit, requireProjectPermission } from '@/lib/access'
import {
  EdgeFunctionError,
  deleteFunction,
  functionLogs,
  readFunctionSource,
  restartFunctionsRuntime,
} from '@/lib/edge-functions'

interface RouteContext {
  params: Promise<{ id: string; name: string }>
}

function failure(error: unknown) {
  if (error instanceof EdgeFunctionError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  console.error('Edge function error:', error)
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
}

/** GET: one function's source and its recent log lines (#149). */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id, name } = await params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if ('response' in auth && auth.response) return auth.response
  try {
    const source = await readFunctionSource(auth.project.slug, name)
    const logs = await functionLogs(auth.project.slug, name)
    return NextResponse.json({ name, source, logs })
  } catch (error) {
    return failure(error)
  }
}

/** DELETE: remove the function; /functions/v1/<name> stops answering. */
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id, name } = await params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if ('response' in auth && auth.response) return auth.response
  try {
    await deleteFunction(auth.project.slug, name)
    // Otherwise a running worker keeps answering for the deleted function.
    await restartFunctionsRuntime(auth.project.slug)
    await recordAudit({
      action: 'project.function.delete',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { name },
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    return failure(error)
  }
}
