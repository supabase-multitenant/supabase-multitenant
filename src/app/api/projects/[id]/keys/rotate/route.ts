import { withProjectLock } from '@/lib/project-lock'
import path from 'node:path'

import type { NextRequest } from 'next/server'

import { getSession, notFound } from '@/lib/api-auth'
import { signingKeys } from '@/lib/api-keys'
import { apiTokenErrorResponse, requirePlatformAccess } from '@/lib/api-tokens'
import { recordAudit, requireProjectPermission } from '@/lib/access'
import { prisma } from '@/lib/db'
import { getProjectsBasePath } from '@/lib/paths'
import { updateProjectEnvVars } from '@/lib/project'
import { recreateServices, waitForServicesRunning } from '@/lib/service-groups'
import { generateJwtSecret, mintProjectKeys } from '@/lib/supabase-jwt'
import { tenantContainerName } from '@/lib/gateway'
import { syncSharedGateway } from '@/lib/tenant-gateway-apply'

export const dynamic = 'force-dynamic'

/**
 * The services that verify a project's keys or secret.
 *
 * All of them read `JWT_SECRET` (or the keys) from their environment, so all of them have to be
 * recreated for a rotation to take effect. `--no-deps` is used by `recreateServices`, so this
 * cannot ripple into the database container.
 */
export const KEY_AWARE_SERVICES = ['auth', 'rest', 'storage', 'realtime', 'functions', 'studio']

/**
 * Rotate a project's anon and service_role keys, and the JWT secret that signs them.
 *
 * Re-minting the keys with the same secret would not revoke anything: an old key still verifies
 * against the secret every service holds. Real rotation therefore replaces `JWT_SECRET` as well,
 * which also invalidates every signed-in end user's access token (and their refresh token, since
 * GoTrue signs that with the same secret). The response says so, and the UI asks before starting.
 *
 * The shared gateway embeds each tenant's keys, so it is regenerated from the database after the
 * new values are written; otherwise it would keep accepting the old key at the edge.
 *
 * Reachable by a platform token (admin scope), a system administrator's session, or a caller with
 * `project:deploy` on the project.
 */
async function handle(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params

  const project = await prisma.project.findFirst({
    where: { OR: [{ id }, { slug: id }] },
    select: { id: true, slug: true, organizationId: true },
  })
  if (!project) return notFound()

  let actor: { id: string; email: string }
  const session = await getSession(request)
  if (session) {
    const auth = await requireProjectPermission(request, project.id, 'project:deploy')
    if (auth.response) return auth.response
    actor = { id: auth.session.user.id, email: auth.session.user.email ?? '' }
  } else {
    try {
      const platform = await requirePlatformAccess(request, 'admin')
      actor = { id: platform.userId, email: platform.email }
    } catch (error) {
      return apiTokenErrorResponse(error)
    }
  }

  const jwtSecret = generateJwtSecret()
  const { anonKey, serviceRoleKey } = mintProjectKeys(jwtSecret, {
    now: Math.floor(Date.now() / 1000),
  })

  // A project with signing keys verifies against its key set, not JWT_SECRET, so the set is rebuilt
  // with the new secret and a new signing key; otherwise the new keys would be refused.
  const enabled = await prisma.projectEnvVar.findFirst({ where: { projectId: project.id, key: 'JWT_KEYS' } })

  // The 1fc753d path: database and .env are written together, merging rather than replacing.
  const written = await updateProjectEnvVars(project.id, {
    JWT_SECRET: jwtSecret,
    ANON_KEY: anonKey,
    SERVICE_ROLE_KEY: serviceRoleKey,
    ...(enabled ? signingKeys(jwtSecret) : {}),
  })
  if (!written.success) {
    return Response.json({ error: written.error ?? 'Could not write the new keys' }, { status: 500 })
  }

  const projectDir = path.join(getProjectsBasePath(), project.slug, 'docker')
  const recreated = await recreateServices(projectDir, KEY_AWARE_SERVICES)
  // Recreating returns before the containers answer. Waiting here means the caller's very next
  // request sees the new keys rather than a 502 from a gateway pointing at a booting service.
  const readiness = await waitForServicesRunning(
    recreated.map((service) => tenantContainerName(project.slug, service)),
    60000
  )
  const gateway = await syncSharedGateway()

  await recordAudit({
    action: 'project.keys_rotate',
    organizationId: project.organizationId ?? '',
    actorId: actor.id,
    actorEmail: actor.email,
    targetType: 'project',
    targetId: project.id,
    // Names only: never the values.
    metadata: { rotated: ['ANON_KEY', 'SERVICE_ROLE_KEY', 'JWT_SECRET'], invalidatesSessions: true },
  })

  return Response.json({
    ok: true,
    keys: { anonKey, serviceRoleKey },
    recreated,
    pending: readiness.pending,
    gateway: { tenants: gateway.tenants },
    invalidatesSessions: true,
    note: 'Every access and refresh token signed with the old secret is now invalid. Clients must use the new keys.',
  })
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  // By id, so that the same project reached by its slug waits in the same line.
  const project = await prisma.project.findFirst({ where: { OR: [{ id }, { slug: id }] }, select: { id: true } })
  return withProjectLock(project?.id ?? id, () => handle(request, ctx))
}
