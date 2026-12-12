'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Boxes, Building2, Loader2, Search } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

/**
 * The ⌘K / Ctrl+K search.
 *
 * It searches the organizations and projects the signed-in person can open, and nothing else: the
 * query is scoped server-side in `/api/search`, so a match the dialog shows is a match the person
 * may actually visit. There is no cached "recent" list — with an empty box the dialog explains
 * itself rather than inventing rows.
 *
 * Keyboard: ⌘K/Ctrl+K toggles it, ↑/↓ move, Enter opens, Esc closes (the dialog primitive owns
 * Esc, so there is one place it is handled).
 */

interface OrganizationHit {
  id: string
  name: string
  slug: string
}

interface ProjectHit {
  id: string
  name: string
  slug: string
  organizationId: string | null
  organization: { id: string; name: string; slug: string } | null
}

interface SearchItem {
  key: string
  label: string
  detail: string
  href: string
  kind: 'organization' | 'project'
}

function SearchResultRow({
  id,
  item,
  active,
  onHover,
  onChoose,
}: {
  id: string
  item: SearchItem
  active: boolean
  onHover: () => void
  onChoose: () => void
}) {
  const Icon = item.kind === 'organization' ? Building2 : Boxes
  return (
    <button
      id={id}
      type="button"
      role="option"
      aria-selected={active}
      onMouseEnter={onHover}
      onClick={onChoose}
      className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm ${
        active ? 'bg-accent text-foreground' : 'text-muted-foreground'
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-foreground">{item.label}</span>
      <span className="max-w-[45%] truncate text-xs text-muted-foreground">{item.detail}</span>
    </button>
  )
}

export function AppSearch() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [organizations, setOrganizations] = useState<OrganizationHit[]>([])
  const [projects, setProjects] = useState<ProjectHit[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(0)
  const [shortcut, setShortcut] = useState('⌘K')

  // The label is a courtesy; the handler below accepts both modifiers everywhere.
  useEffect(() => {
    if (!/mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)) setShortcut('Ctrl K')
  }, [])

  // A single global shortcut, so it works from any page and from inside a form field.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((current) => !current)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  // Opening always starts from a clean box; closing drops the results so the next open cannot show
  // a previous search.
  useEffect(() => {
    if (!open) {
      setQuery('')
      setOrganizations([])
      setProjects([])
      setError('')
      setActive(0)
      setLoading(false)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const text = query.trim()
    if (!text) {
      setOrganizations([])
      setProjects([])
      setError('')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')
    setOrganizations([])
    setProjects([])

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(text)}`, {
          signal: controller.signal,
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(body.error ?? 'Search failed')
        setOrganizations(body.organizations ?? [])
        setProjects(body.projects ?? [])
      } catch (caught) {
        if (controller.signal.aborted) return
        setError(caught instanceof Error ? caught.message : 'Search failed')
        setOrganizations([])
        setProjects([])
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 150)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  const items = useMemo<SearchItem[]>(() => {
    const result: SearchItem[] = []
    for (const organization of organizations) {
      result.push({
        key: `organization:${organization.id}`,
        label: organization.name,
        detail: organization.slug,
        href: `/org/${organization.id}`,
        kind: 'organization',
      })
    }
    for (const project of projects) {
      result.push({
        key: `project:${project.id}`,
        label: project.name,
        detail: project.organization?.name ?? 'No organization',
        href: `/project/${project.id}`,
        kind: 'project',
      })
    }
    return result
  }, [organizations, projects])

  useEffect(() => {
    setActive(0)
  }, [items])

  // Keep the highlighted row in view when the arrows walk past the visible rows.
  useEffect(() => {
    if (!open) return
    document.getElementById(`app-search-option-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const choose = useCallback(
    (item: SearchItem) => {
      setOpen(false)
      router.push(item.href)
    },
    [router]
  )

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (items.length > 0) setActive((current) => (current + 1) % items.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (items.length > 0) setActive((current) => (current - 1 + items.length) % items.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = items[active]
      if (item) choose(item)
    }
  }

  const trimmed = query.trim()

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Search organizations and projects"
          className="hidden items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent md:flex"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Search...</span>
          <kbd className="ml-6 font-mono text-[11px]">{shortcut}</kbd>
        </button>
      </DialogTrigger>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Search organizations and projects"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent md:hidden"
        >
          <Search className="h-3.5 w-3.5" />
        </button>
      </DialogTrigger>

      <DialogContent
        className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const input = document.getElementById('app-search-input') as HTMLInputElement | null
          input?.focus()
        }}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Search organizations and projects you can open.
        </DialogDescription>

        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            id="app-search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Search organizations and projects..."
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="app-search-listbox"
            aria-activedescendant={items.length > 0 ? `app-search-option-${active}` : undefined}
            aria-label="Search"
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full bg-transparent pr-8 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" /> : null}
        </div>

        <div
          id="app-search-listbox"
          role="listbox"
          aria-label="Search results"
          className="max-h-80 overflow-y-auto p-2"
        >
          {error ? <p className="px-3 py-6 text-center text-sm text-destructive">{error}</p> : null}

          {!error && !trimmed ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              Type to find an organization or project you can open.
            </p>
          ) : null}

          {!error && trimmed && loading && items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">Searching…</p>
          ) : null}

          {!error && trimmed && !loading && items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              Nothing matches “{trimmed}”.
            </p>
          ) : null}

          {organizations.length > 0 ? (
            <div role="presentation">
              <p className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                Organizations
              </p>
              {organizations.map((organization, index) => (
                <SearchResultRow
                  key={organization.id}
                  id={`app-search-option-${index}`}
                  item={items[index]}
                  active={active === index}
                  onHover={() => setActive(index)}
                  onChoose={() => choose(items[index])}
                />
              ))}
            </div>
          ) : null}

          {projects.length > 0 ? (
            <div role="presentation">
              <p className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                Projects
              </p>
              {projects.map((project, offset) => {
                const index = organizations.length + offset
                return (
                  <SearchResultRow
                    key={project.id}
                    id={`app-search-option-${index}`}
                    item={items[index]}
                    active={active === index}
                    onHover={() => setActive(index)}
                    onChoose={() => choose(items[index])}
                  />
                )
              })}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          <span>↑↓ to move · ↵ to open · esc to close</span>
          {items.length > 0 ? (
            <span>
              {items.length} result{items.length === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
