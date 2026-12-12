import { notFound, redirect } from 'next/navigation'

import { AppTopbar } from '@/components/app-topbar'
import { OrgSidebar } from '@/components/org-sidebar'
import { getSessionUser } from '@/lib/auth'
import { loadOrgAccess } from '@/lib/access'
import { prisma } from '@/lib/db'
import { measureProjectUsage, type ProjectUsage } from '@/lib/project-usage'

export const dynamic = 'force-dynamic'

function formatBytes(value: number | null): string {
  if (value === null) return 'unavailable'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${size < 10 && unit > 0 ? size.toFixed(1) : Math.round(size)} ${units[unit]}`
}

function formatCount(value: number | null): string {
  return value === null ? 'unavailable' : String(value)
}

function sum(values: Array<number | null>): number | null {
  const known = values.filter((value): value is number => value !== null)
  return known.length === 0 ? null : known.reduce((total, value) => total + value, 0)
}

/**
 * Organization usage: measured numbers only.
 *
 * Every figure comes from `measureProjectUsage` (docker stats, pg_database_size, live row counts,
 * storage bytes on disk). Anything that cannot be measured reads "unavailable" — there are no
 * invented quotas or plan limits here, because a self-hosted install has no plan to enforce (#64,
 * #154).
 */
export default async function OrgUsagePage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params
  const user = await getSessionUser()
  if (!user) redirect(`/auth/login?next=/org/${orgId}/usage`)

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true, projects: { select: { id: true, name: true, slug: true }, orderBy: { createdAt: 'asc' } } },
  })
  if (!org) notFound()

  const access = await loadOrgAccess(user.id, orgId)
  // The same permission that guards one project's usage guards the whole organization's.
  if (!access?.permissions.includes('analytics:read')) notFound()

  const slugs = org.projects.map((project) => project.slug)
  const rows: Array<{ project: { id: string; name: string; slug: string }; usage: ProjectUsage | null }> =
    await Promise.all(
      org.projects.map(async (project) => {
        try {
          return { project, usage: await measureProjectUsage(project.slug, slugs) }
        } catch (error) {
          console.error(`Usage: could not measure ${project.slug}:`, error)
          return { project, usage: null }
        }
      })
    )

  const total = {
    databaseBytes: sum(rows.map((row) => row.usage?.databaseBytes ?? null)),
    connections: sum(rows.map((row) => row.usage?.connections ?? null)),
    endUsers: sum(rows.map((row) => row.usage?.endUsers ?? null)),
    activeUsers30d: sum(rows.map((row) => row.usage?.activeUsers30d ?? null)),
    storageBytes: sum(rows.map((row) => row.usage?.storageBytes ?? null)),
    memoryBytes: sum(rows.map((row) => row.usage?.memoryBytes ?? null)),
  }

  return (
    <div className="min-h-screen bg-background">
      <AppTopbar
        crumbs={[
          { label: 'Organizations', href: '/organizations' },
          { label: org.name, href: `/org/${org.id}` },
          { label: 'Usage' },
        ]}
        user={user}
      />
      <div className="flex">
        <OrgSidebar orgId={org.id} active="usage" permissions={access.permissions} />
        <main className="min-w-0 flex-1 px-6 py-10">
          <h1 className="text-2xl font-semibold text-foreground">Usage</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Measured from this host right now. Anything that cannot be read says “unavailable” —
            there are no quotas to compare against.
          </p>

          <div className="mt-8 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Database</th>
                  <th className="px-4 py-3">Connections</th>
                  <th className="px-4 py-3">End users</th>
                  <th className="px-4 py-3">Active 30d</th>
                  <th className="px-4 py-3">Storage</th>
                  <th className="px-4 py-3">Container memory</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(({ project, usage }) => (
                  <tr key={project.id}>
                    <td className="px-4 py-3">
                      <a href={`/project/${project.id}`} className="text-foreground hover:underline">
                        {project.name}
                      </a>
                      <div className="font-mono text-xs text-muted-foreground">{project.slug}</div>
                    </td>
                    <td className="px-4 py-3">{formatBytes(usage?.databaseBytes ?? null)}</td>
                    <td className="px-4 py-3">{formatCount(usage?.connections ?? null)}</td>
                    <td className="px-4 py-3">{formatCount(usage?.endUsers ?? null)}</td>
                    <td className="px-4 py-3">{formatCount(usage?.activeUsers30d ?? null)}</td>
                    <td className="px-4 py-3">{formatBytes(usage?.storageBytes ?? null)}</td>
                    <td className="px-4 py-3">{formatBytes(usage?.memoryBytes ?? null)}</td>
                  </tr>
                ))}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                      This organization has no projects yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
              {rows.length > 0 ? (
                <tfoot className="bg-muted font-medium text-foreground">
                  <tr>
                    <td className="px-4 py-3">Total</td>
                    <td className="px-4 py-3">{formatBytes(total.databaseBytes)}</td>
                    <td className="px-4 py-3">{formatCount(total.connections)}</td>
                    <td className="px-4 py-3">{formatCount(total.endUsers)}</td>
                    <td className="px-4 py-3">{formatCount(total.activeUsers30d)}</td>
                    <td className="px-4 py-3">{formatBytes(total.storageBytes)}</td>
                    <td className="px-4 py-3">{formatBytes(total.memoryBytes)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </main>
      </div>
    </div>
  )
}
