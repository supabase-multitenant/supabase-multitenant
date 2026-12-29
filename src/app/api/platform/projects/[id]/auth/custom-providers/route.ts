import { NextRequest, NextResponse } from 'next/server'

import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import {
  CustomProviderError,
  createCustomProvider,
  deleteCustomProvider,
  listCustomProviders,
} from '@/lib/custom-providers'
import { prisma } from '@/lib/db'

interface RouteContext {
  params: Promise<{ id: string }>
}

async function projectId(idOrSlug: string): Promise<string | null> {
  const found = await prisma.project.findFirst({ where: { OR: [{ slug: idOrSlug }, { id: idOrSlug }] }, select: { id: true } })
  return found?.id ?? null
}

const missing = () => NextResponse.json({ error: 'No such project' }, { status: 404 })

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    await requirePlatformAccess(request, 'read')
    const id = await projectId((await params).id)
    if (!id) return missing()
    return NextResponse.json(await listCustomProviders(id))
  } catch (error) {
    if (error instanceof CustomProviderError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requirePlatformAccess(request, 'admin')
    const id = await projectId((await params).id)
    if (!id) return missing()
    const provider = await createCustomProvider(id, await request.json().catch(() => ({})))
    return NextResponse.json({ provider }, { status: 201 })
  } catch (error) {
    if (error instanceof CustomProviderError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    await requirePlatformAccess(request, 'admin')
    const id = await projectId((await params).id)
    if (!id) return missing()
    const identifier = request.nextUrl.searchParams.get('identifier') ?? ''
    await deleteCustomProvider(id, identifier)
    return NextResponse.json({ deleted: identifier })
  } catch (error) {
    if (error instanceof CustomProviderError) return NextResponse.json({ error: error.message }, { status: error.status })
    return apiTokenErrorResponse(error)
  }
}
