import { notFound, redirect } from 'next/navigation'

import { AppTopbar } from '@/components/app-topbar'
import { OrgSidebar } from '@/components/org-sidebar'
import { getSessionUser } from '@/lib/auth'
import { loadOrgAccess } from '@/lib/access'
import { prisma } from '@/lib/db'
import { SettingsClient } from './settings-client'

export const dynamic = 'force-dynamic'

/**
 * Organization settings > General.
 *
 * Rename, the read-only slug, and deletion. Deletion lists the projects it will destroy and
 * requires the organization's name typed exactly; the API refuses a non-empty organization without
 * `force=true`, and that confirmation is what `force` stands for here.
 */
export default async function OrgSettingsPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params
  const user = await getSessionUser()
  if (!user) redirect(`/auth/login?next=/org/${orgId}/settings`)

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      id: true,
      name: true,
      slug: true,
      createdAt: true,
      projects: { select: { id: true, name: true, slug: true }, orderBy: { createdAt: 'asc' } },
    },
  })
  if (!org) notFound()

  const access = await loadOrgAccess(user.id, orgId)
  if (!access) notFound()

  return (
    <div className="min-h-screen bg-background">
      <AppTopbar
        crumbs={[
          { label: 'Organizations', href: '/organizations' },
          { label: org.name, href: `/org/${org.id}` },
          { label: 'Settings' },
        ]}
        user={user}
      />
      <div className="flex">
        <OrgSidebar orgId={org.id} active="settings" permissions={access.permissions} />
        <main className="flex-1 px-6 py-10">
          <SettingsClient
            org={{ id: org.id, name: org.name, slug: org.slug }}
            projects={org.projects}
            canUpdate={access.permissions.includes('org:update')}
            canDelete={access.permissions.includes('org:delete')}
          />
        </main>
      </div>
    </div>
  )
}
