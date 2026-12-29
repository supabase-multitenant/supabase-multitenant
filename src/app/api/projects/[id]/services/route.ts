import { withProjectLock } from '@/lib/project-lock'
import fs from 'node:fs/promises'
import { NextRequest, NextResponse } from 'next/server'
import { ensureTenantPostgresPassword } from '@/lib/tenant-db-auth'
import path from 'node:path'
import { enableKeyLines } from '@/lib/api-keys'
import { prisma } from '@/lib/db'
import { recordAudit, requireProjectPermission } from '@/lib/access'
import { getProjectsBasePath } from '@/lib/paths'
import { ensureOptionalServicesInCompose } from '@/lib/add-services'
import { backfillStorageEnv } from '@/lib/storage-env'
import { slotFromEnv, tenantSlot } from '@/lib/tenant-gateway'
import { syncSharedGateway } from '@/lib/tenant-gateway-apply'
import {
  ENABLED_SERVICES_KEY,
  applyServiceGroups,
  groupCatalog,
  parseEnabledGroups,
  serializeEnabledGroups,
} from '@/lib/service-groups'

interface RouteContext {
  params: Promise<{ id: string }>
}

/** GET: the catalog plus what this project currently wants running. */
export async function GET(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params
  const auth = await requireProjectPermission(request, id, 'project:read')
  if ('response' in auth) return auth.response

  const envVars = await prisma.projectEnvVar.findMany({ where: { projectId: id } })
  const map = Object.fromEntries(envVars.map((e) => [e.key, e.value]))

  let enabled: string[]
  try {
    enabled = parseEnabledGroups(map[ENABLED_SERVICES_KEY])
  } catch (error) {
    // A bad stored value must not make this endpoint unusable — report both.
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Invalid ENABLED_SERVICES value',
        raw: map[ENABLED_SERVICES_KEY] ?? null,
        groups: groupCatalog(),
      },
      { status: 500 }
    )
  }

  return NextResponse.json({ enabled, groups: groupCatalog(), raw: map[ENABLED_SERVICES_KEY] ?? null })
}

/**
 * POST: set the enabled groups and bring the containers in line.
 *
 * Body: { groups: string[] }
 *
 * Stopping a group is a `docker compose stop`, so the containers and their volumes survive and
 * re-enabling is a fast start rather than a rebuild.
 */
async function handle(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params
  const auth = await requireProjectPermission(request, id, 'project:deploy')
  if ('response' in auth) return auth.response

  let body: { groups?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!Array.isArray(body.groups) || body.groups.some((g) => typeof g !== 'string')) {
    return NextResponse.json({ error: '`groups` must be an array of strings' }, { status: 400 })
  }

  let serialized: string
  try {
    serialized = serializeEnabledGroups(body.groups as string[])
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid groups' },
      { status: 400 }
    )
  }

  const project = await prisma.project.findUnique({ where: { id } })
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 })
  }

  const projectDir = path.join(getProjectsBasePath(), project.slug, 'docker')

  const groups = parseEnabledGroups(serialized)

  // A project created without storage/realtime/functions has no block for them in its compose, so
  // there is nothing to start (#148). Add the missing blocks first, built exactly as creation does.
  let added: string[] = []
  try {
    const envRows = await prisma.projectEnvVar.findMany({ where: { projectId: id } })
    const slot = slotFromEnv(Object.fromEntries(envRows.map((e) => [e.key, e.value])))
    if (slot === null) throw new Error('Project has no GATEWAY_SLOT; run gateway sync first')
    added = await ensureOptionalServicesInCompose({
      projectDir,
      slug: project.slug,
      gatewayPort: tenantSlot(slot).listenerPort,
      groups,
    })
    if (added.includes('storage')) await backfillStorageEnv([project.slug])
    // A block added now comes from the core with its key lines off.
    if (added.length > 0 && envRows.some((e) => e.key === 'JWT_KEYS' && e.value)) {
      const file = path.join(projectDir, 'docker-compose.yml')
      await fs.writeFile(file, enableKeyLines(await fs.readFile(file, 'utf8')))
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add services to the compose' },
      { status: 500 }
    )
  }

  // A service added now may be the first to log in as a role whose password has drifted, so
  // reconcile before it starts. The database is already running for any project that can get here.
  try {
    const password = await prisma.projectEnvVar.findUnique({
      where: { projectId_key: { projectId: id, key: 'POSTGRES_PASSWORD' } },
    })
    if (password) await ensureTenantPostgresPassword(project.slug, password.value)
  } catch (error) {
    console.warn('services: could not reconcile the database passwords:', error)
  }

  let result
  try {
    result = await applyServiceGroups({
      projectDir,
      groups,
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to apply service groups' },
      { status: 500 }
    )
  }

  // New containers must be reachable through the tenant's gateway listener.
  if (added.length > 0) {
    try {
      await syncSharedGateway()
    } catch (error) {
      console.error(`services: gateway sync after adding ${added.join(', ')} failed:`, error)
    }
  }

  // Only record the change once it actually took effect, so the stored value never claims a state
  // the containers are not in.
  await prisma.projectEnvVar.upsert({
    where: { projectId_key: { projectId: id, key: ENABLED_SERVICES_KEY } },
    create: { projectId: id, key: ENABLED_SERVICES_KEY, value: serialized },
    update: { value: serialized },
  })

  await recordAudit({
    action: 'project.services.update',
    organizationId: auth.project.organizationId,
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    targetType: 'project',
    targetId: id,
    metadata: { enabled: serialized, added, ...result },
  })

  return NextResponse.json({
    success: true,
    enabled: groups,
    added,
    ...result,
  })
}

export async function POST(request: NextRequest, ctx: RouteContext) {
  const { id } = await ctx.params
  // By id, so that the same project reached by its slug waits in the same line.
  const project = await prisma.project.findFirst({ where: { OR: [{ id }, { slug: id }] }, select: { id: true } })
  return withProjectLock(project?.id ?? id, () => handle(request, ctx))
}
