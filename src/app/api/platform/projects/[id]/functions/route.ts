import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { prisma } from '@/lib/db'
import { EdgeFunctionError, deployFunction, listFunctions, restartFunctionsRuntime } from '@/lib/edge-functions'

interface RouteContext {
  params: Promise<{ id: string }>
}

const find = (idOrSlug: string) =>
  prisma.project.findFirst({ where: { OR: [{ slug: idOrSlug }, { id: idOrSlug }] }, select: { id: true, slug: true } })

const failure = (error: unknown) =>
  error instanceof EdgeFunctionError
    ? NextResponse.json({ error: error.message }, { status: error.status })
    : apiTokenErrorResponse(error)

/** The panel's function list and deploy, for a platform token. */
export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    await requirePlatformAccess(request, 'read')
    const project = await find((await params).id)
    if (!project) return NextResponse.json({ error: 'No such project' }, { status: 404 })
    return NextResponse.json({ functions: await listFunctions(project.slug) })
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const actor = await requirePlatformAccess(request, 'admin')
    const project = await find((await params).id)
    if (!project) return NextResponse.json({ error: 'No such project' }, { status: 404 })
    const body = (await request.json().catch(() => ({}))) as { name?: unknown; source?: unknown }
    const fn = await deployFunction(project.slug, body.name as string, body.source)
    if (fn.replaced) await restartFunctionsRuntime(project.slug)
    await prisma.auditLog
      .create({
        data: {
          action: 'project.function.deploy',
          targetType: 'project',
          targetId: project.id,
          actorId: actor.userId,
          metadata: { name: fn.name, via: actor.kind },
        },
      })
      .catch(() => undefined)
    return NextResponse.json({ function: fn }, { status: 201 })
  } catch (error) {
    return failure(error)
  }
}
