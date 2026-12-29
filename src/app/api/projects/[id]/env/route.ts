import { NextRequest, NextResponse } from 'next/server'
import { signingKeys } from '@/lib/api-keys'
import { hasDatabase } from '@/lib/fresh-secrets'
import { isPlatformSet, ROTATE_ONLY, isOwnedElsewhere, readableEnv } from '@/lib/env-owned'
import { updateProjectEnvVars } from '@/lib/project'
import { prisma } from '@/lib/db'
import { recordAudit, requireProjectPermission } from '@/lib/access'

interface RouteContext {
  params: Promise<{
    id: string
  }>
}

/**
 * Environment variables, which include the project's API keys.
 *
 * Reading them is `env:read` — a distinct permission precisely because it
 * exposes secrets: a viewer can inspect a project without being able to drain
 * its service-role key. Settings with their own screen are not returned (`env-owned.ts`).
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  try {
    const auth = await requireProjectPermission(request, id, 'env:read')
    if (auth.response) return auth.response

    const envVars = await prisma.projectEnvVar.findMany({
      where: { projectId: id }
    })

    return NextResponse.json({ envVars: readableEnv(envVars) })
  } catch (error) {
    console.error('Get env vars error:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const { id } = await params
  try {
    const auth = await requireProjectPermission(request, id, 'env:write')
    if (auth.response) return auth.response

    const envVars = await request.json()

    if (!envVars || typeof envVars !== 'object') {
      return NextResponse.json(
        { error: 'Invalid environment variables' },
        { status: 400 }
      )
    }

    // Each setting is one line of the project's file; a line break would write further settings.
    const broken = Object.entries(envVars as Record<string, unknown>).some(
      ([key, value]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || (typeof value === 'string' && /[\r\n]/.test(value))
    )
    if (broken) {
      return NextResponse.json({ error: 'Names are letters, digits and _, and values are a single line' }, { status: 400 })
    }

    // A merge: the editor sends what was changed on it, and has no way to delete a setting.
    const changes = Object.fromEntries(
      Object.entries(envVars as Record<string, unknown>)
        .filter(([key, value]) => typeof value === 'string' && !isOwnedElsewhere(key) && !isPlatformSet(key))
        .map(([key, value]) => [key, value as string])
    )
    const signed: Record<string, string> = {}
    const stored = await prisma.projectEnvVar.findMany({ where: { projectId: id, key: { in: [...ROTATE_ONLY, 'JWT_KEYS'] } } })
    const now = new Map(stored.map((row) => [row.key, row.value]))
    if (now.get('JWT_KEYS') && ROTATE_ONLY.some((key) => key in changes && changes[key] !== now.get(key))) {
      if (await hasDatabase(auth.project.slug)) {
        return NextResponse.json({ error: 'The JWT secret and API keys of this project change by rotating them' }, { status: 409 })
      }
      // Not deployed yet: nothing has been signed, so the key sets follow the new secret.
      if (changes.JWT_SECRET) Object.assign(signed, signingKeys(changes.JWT_SECRET))
    }
    const result = await updateProjectEnvVars(id, { ...changes, ...signed })

    if (!result.success) {
      return NextResponse.json(
        { error: result.error },
        { status: 500 }
      )
    }

    await recordAudit({
      // Names only — never the values.
      action: 'project.env_write',
      organizationId: auth.project.organizationId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'project',
      targetId: id,
      metadata: { keys: Object.keys(changes) },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Update env vars error:', error)
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}
