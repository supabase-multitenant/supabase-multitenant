import { NextRequest, NextResponse } from 'next/server'
import { runVault, shipWal } from '@/lib/vault'
import { disablePitr, enablePitr, pitrProjects } from '@/lib/wal'
import { prisma } from '@/lib/db'
import { requirePanelOwner } from '@/lib/access'
import {
  DEFAULT_RETENTION,
  createDatabaseBackup,
  createStorageBackup,
  pruneBackups,
} from '@/lib/backup'

/**
 * Run scheduled backups for every active project.
 *
 * Called by a host cron (or any scheduler). Two ways in:
 *  - an authenticated panel session (the UI can trigger a run manually), or
 *  - `x-backup-token: $BACKUP_CRON_TOKEN` for unattended callers.
 *
 * A failure on one project must not stop the others, so each is isolated and
 * the outcome is reported per project.
 */
export async function POST(request: NextRequest) {
  try {
    const cronToken = process.env.BACKUP_CRON_TOKEN
    const supplied = request.headers.get('x-backup-token')
    const authorisedByToken = Boolean(cronToken) && supplied === cronToken

    if (!authorisedByToken) {
      // Covers every organization's projects, so it takes the panel owner, not any session.
      const owner = await requirePanelOwner(request)
      if (owner.response) return owner.response
    }

    const body = await request.json().catch(() => ({}))
    const includeStorage: boolean = body?.includeStorage === true

    // `{"vault": true}`: only the encrypted platform snapshot, now.
    if (body?.vault === true) {
      return NextResponse.json(await runVault(await prisma.project.findMany({ select: { slug: true } })))
    }

    // `{"pitr": "<slug>", "enabled": true|false}`: point-in-time recovery for one project.
    if (typeof body?.pitr === 'string') {
      const project = await prisma.project.findUnique({ where: { slug: body.pitr }, select: { slug: true } })
      if (!project) return NextResponse.json({ error: 'No such project' }, { status: 404 })
      await (body.enabled === false ? disablePitr : enablePitr)(project.slug)
      return NextResponse.json({ pitr: await pitrProjects() })
    }
    // `{"wal": true}`: ship the collected log now.
    if (body?.wal === true) return NextResponse.json({ shipped: await shipWal() })

    const projects = await prisma.project.findMany({
      where: { status: 'active' },
      select: { id: true, slug: true },
      orderBy: { createdAt: 'asc' },
    })

    const results: Array<{
      slug: string
      ok: boolean
      database?: string
      storage?: string
      pruned?: number
      error?: string
    }> = []

    for (const project of projects) {
      try {
        const database = await createDatabaseBackup(project)
        let storage: string | undefined

        if (includeStorage) {
          const archive = await createStorageBackup(project)
          storage = archive.fileName
        }

        const pruned = await pruneBackups(project.id, DEFAULT_RETENTION)
        results.push({ slug: project.slug, ok: true, database: database.fileName, storage, pruned: pruned.length })
      } catch (error) {
        results.push({
          slug: project.slug,
          ok: false,
          error: error instanceof Error ? error.message : 'unknown error',
        })
      }
    }

    const failed = results.filter((r) => !r.ok)

    return NextResponse.json(
      {
        ran: results.length,
        failed: failed.length,
        retention: DEFAULT_RETENTION,
        results,
      },
      { status: failed.length > 0 ? 207 : 200 }
    )
  } catch (error) {
    console.error('Scheduled backup run error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET() {
  return NextResponse.json({
    hint: 'POST to run backups for all active projects. Auth: panel owner session, or x-backup-token matching BACKUP_CRON_TOKEN.',
    retention: DEFAULT_RETENTION,
  })
}
