import { NextResponse } from 'next/server'

import { getSessionUser } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { isSystemAdmin } from '@/lib/system-admin'
import { projectsForGateway, syncSharedGateway } from '@/lib/tenant-gateway-apply'
import { slotFromEnv, tenantSlot } from '@/lib/tenant-gateway'
import { projectDomainOf } from '@/lib/project-domain'
import { platformBaseDomainOrThrow, writeTenantRouterFile } from '@/lib/tenant-provisioning'
import { tightenTenantSecretFiles } from '@/lib/tenant-secret-files'
import { backfillStorageEnv, storageEnvVars } from '@/lib/storage-env'
import { backfillStudioNames } from '@/lib/studio-names-apply'

export const dynamic = 'force-dynamic'

/**
 * Re-derive the shared gateway from the database.
 *
 * The gateway's clusters and listeners are *generated*, never hand-edited, so this is the
 * single repair action for the whole plane: it re-writes every tenant's router file, joins
 * each tenant network, rewrites the envoy config and reloads it. Run it after a machine
 * restart, after a manual `docker` change, or when a project's host stops answering.
 *
 * Admin-only, and deliberately a 404 for everyone else: whether a host is reachable is not
 * information a tenant should be able to probe.
 *
 * Projects without a `GATEWAY_SLOT` are reported, never guessed at — two tenants on one
 * listener would answer one project's host with another project's data.
 */
export async function POST() {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { role: true, disabled: true },
  })
  if (!record || record.disabled || !isSystemAdmin(record.role)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  try {
    const baseDomain = platformBaseDomainOrThrow()
    const projects = await projectsForGateway()

    const routers: Array<{ slug: string; file?: string; error?: string }> = []
    const missingSlots: string[] = []

    for (const project of projects) {
      const slot = slotFromEnv(project.env)
      if (slot === null) {
        missingSlots.push(project.slug)
        continue
      }
      try {
        const file = await writeTenantRouterFile({
          slug: project.slug,
          slot: tenantSlot(slot),
          baseDomain: projectDomainOf(project.env, baseDomain),
          customApiDomain: project.domain,
        })
        routers.push({ slug: project.slug, file })
      } catch (error) {
        routers.push({
          slug: project.slug,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    const synced = await syncSharedGateway()

    // Repair half of #113: tighten secret files written before the writer set the mode. Syncing
    // the gateway is the documented "put the data plane back right" action, so the repair rides
    // along with it instead of needing a second operation an operator has to remember.
    const secretFiles = await tightenTenantSecretFiles(projects.map((project) => project.slug))
    // Repair half of #163: projects created without GLOBAL_S3_BUCKET cannot upload. The value
    // lands in each project's .env and applies the next time its stack is recreated.
    const storageEnv = await backfillStorageEnv(projects.map((project) => project.slug))
    // The env editor loads from the database, so the file-only repair above must be mirrored there
    // or the next edit would show a project without these keys (#163 follow-up).
    const storageEnvDb = { mirrored: 0 }
    if (storageEnv.projects.length > 0) {
      const rows = await prisma.project.findMany({
        where: { slug: { in: storageEnv.projects } },
        select: {
          id: true,
          slug: true,
          envVars: {
            where: { key: { in: Object.keys(storageEnvVars('')) } },
            select: { key: true, value: true },
          },
        },
      })
      for (const row of rows) {
        const have = new Map(row.envVars.map((v) => [v.key, v.value]))
        for (const [key, value] of Object.entries(storageEnvVars(row.slug))) {
          if (have.get(key)) continue
          await prisma.projectEnvVar.upsert({
            where: { projectId_key: { projectId: row.id, key } },
            update: { value },
            create: { projectId: row.id, key, value },
          })
          storageEnvDb.mirrored++
        }
      }
    }
    if (storageEnv.failed.length > 0) {
      console.error(
        `Gateway sync: could not backfill ${storageEnv.failed.length} storage env file(s): ${storageEnv.failed
          .map((f) => `${f.file} (${f.error})`)
          .join(', ')}`
      )
    }
    if (secretFiles.failed.length > 0) {
      console.error(
        `Gateway sync: could not tighten ${secretFiles.failed.length} secret file(s): ${secretFiles.failed
          .map((f) => `${f.file} (${f.error})`)
          .join(', ')}`
      )
    }

    const studioNames = await backfillStudioNames(projects.map((project) => project.slug))
    if (studioNames.failed.length > 0) {
      console.error(
        `Gateway sync: could not rename ${studioNames.failed.length} Studio(s): ${studioNames.failed
          .map((f) => `${f.slug} (${f.error})`)
          .join(', ')}`
      )
    }

    return NextResponse.json({
      ok: true,
      tenants: synced.tenants,
      ports: synced.ports,
      skipped: synced.skipped,
      missingSlots,
      routers,
      secretFiles,
      storageEnv,
      storageEnvDb,
      studioNames,
    })
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Gateway sync failed' },
      { status: 500 }
    )
  }
}
