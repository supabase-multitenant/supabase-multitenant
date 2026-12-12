import Link from 'next/link'
import { Boxes, Gauge, History, Settings, Users } from 'lucide-react'

/**
 * The organization sidebar, shared by every organization page.
 *
 * Every entry links to a page that exists. The mockup's Integrations and Billing entries were
 * removed rather than left as dead placeholders: there is nothing to integrate with yet (#63) and
 * nothing to pay for on a self-hosted install.
 */
const entries = [
  { key: 'projects', label: 'Projects', icon: Boxes, href: '', permission: null },
  { key: 'team', label: 'Team', icon: Users, href: '/team', permission: null },
  { key: 'usage', label: 'Usage', icon: Gauge, href: '/usage', permission: 'analytics:read' },
  { key: 'audit', label: 'Audit log', icon: History, href: '/audit', permission: 'audit:read' },
  { key: 'settings', label: 'Organization settings', icon: Settings, href: '/settings', permission: null },
] as const

export type OrgSidebarKey = (typeof entries)[number]['key']

export function OrgSidebar({
  orgId,
  active,
  permissions,
}: {
  orgId: string
  active: OrgSidebarKey
  /** When given, entries the role cannot open are not rendered at all. */
  permissions?: string[]
}) {
  return (
    <aside className="hidden w-56 shrink-0 border-r border-border bg-surface p-3 md:block">
      <nav className="space-y-1">
        {entries.map((entry) => {
          if (entry.permission && permissions && !permissions.includes(entry.permission)) return null
          const isActive = entry.key === active
          const className = `flex items-center gap-2.5 rounded-md px-3 py-2 text-sm ${
            isActive
              ? 'bg-accent text-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          }`
          return (
            <Link
              key={entry.key}
              href={`/org/${orgId}${entry.href}`}
              aria-current={isActive ? 'page' : undefined}
              className={className}
            >
              <entry.icon className="h-4 w-4" /> {entry.label}
            </Link>
          )
        })}
      </nav>
    </aside>
  )
}
