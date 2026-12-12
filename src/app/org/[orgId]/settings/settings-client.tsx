'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Check, Copy, Loader2 } from 'lucide-react'

/**
 * Rename, copy the slug, delete.
 *
 * Controls the caller's role does not allow are not rendered at all: `org:update` for the name,
 * `org:delete` for the destructive section. The server enforces the same permissions, so hiding is
 * for clarity, not for safety.
 */
export function SettingsClient({
  org,
  projects,
  canUpdate,
  canDelete,
}: {
  org: { id: string; name: string; slug: string }
  projects: Array<{ id: string; name: string; slug: string }>
  canUpdate: boolean
  canDelete: boolean
}) {
  const router = useRouter()
  const [name, setName] = useState(org.name)
  const [savedName, setSavedName] = useState(org.name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  async function save() {
    const next = name.trim()
    if (!next || saving || next === savedName) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/organizations/${org.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: next }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Could not rename the organization')
      setSavedName(next)
      setNotice('Organization name saved.')
      router.refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not rename the organization')
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (confirmText !== org.name || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      const response = await fetch(`/api/organizations/${org.id}?force=true`, { method: 'DELETE' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Could not delete the organization')
      router.push('/organizations')
      router.refresh()
    } catch (caught) {
      setDeleteError(caught instanceof Error ? caught.message : 'Could not delete the organization')
      setDeleting(false)
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-semibold text-foreground">Settings</h1>

      <section className="mt-8">
        <h2 className="text-lg font-medium text-foreground">Organization details</h2>
        <div className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
          <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <label htmlFor="org-name" className="text-sm text-foreground">
              Organization name
            </label>
            <input
              id="org-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={!canUpdate || saving}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:opacity-60 sm:w-80"
            />
          </div>

          <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <label htmlFor="org-slug" className="text-sm text-foreground">
                Organization slug
              </label>
              <p className="text-xs text-muted-foreground">Fixed at creation; used in URLs and API paths.</p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-80">
              <input
                id="org-slug"
                value={org.slug}
                readOnly
                className="min-w-0 flex-1 rounded-md border border-input bg-muted px-3 py-2 font-mono text-sm text-muted-foreground"
              />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(org.slug)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs hover:bg-accent"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {canUpdate ? (
            <div className="flex items-center justify-end gap-2 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  setName(savedName)
                  setError('')
                  setNotice('')
                }}
                disabled={saving || name === savedName}
                className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving || !name.trim() || name.trim() === savedName}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-brand-foreground disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Save
              </button>
            </div>
          ) : (
            <p className="px-5 py-3 text-xs text-muted-foreground">
              Your role does not include editing the organization.
            </p>
          )}
        </div>
        {error ? <p className="mt-2 text-sm text-destructive">{error}</p> : null}
        {notice ? <p className="mt-2 text-sm text-emerald-500">{notice}</p> : null}
      </section>

      {canDelete ? (
        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Delete organization</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Permanently remove this organization and everything in it. This cannot be undone.
          </p>

          <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/5 p-5">
            <p className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Deleting this organization also destroys{' '}
                {projects.length === 0
                  ? 'no projects (it has none).'
                  : `${projects.length} project${projects.length === 1 ? '' : 's'}, including their databases and files:`}
              </span>
            </p>
            {projects.length > 0 ? (
              <ul className="mt-2 space-y-1 pl-6 text-sm text-foreground">
                {projects.map((project) => (
                  <li key={project.id}>
                    {project.name} <span className="font-mono text-xs text-muted-foreground">({project.slug})</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {!confirmOpen ? (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="mt-4 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground"
              >
                Delete organization
              </button>
            ) : (
              <div className="mt-4 space-y-3">
                <label htmlFor="confirm-name" className="block text-sm text-foreground">
                  Type <span className="font-mono font-semibold">{org.name}</span> to confirm:
                </label>
                <input
                  id="confirm-name"
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                  autoFocus
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-destructive focus:ring-2 focus:ring-destructive/25 sm:w-80"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={remove}
                    disabled={confirmText !== org.name || deleting}
                    className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground disabled:opacity-50"
                  >
                    {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Delete forever
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmOpen(false)
                      setConfirmText('')
                      setDeleteError('')
                    }}
                    disabled={deleting}
                    className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
                {deleteError ? <p className="text-sm text-destructive">{deleteError}</p> : null}
              </div>
            )}
          </div>
        </section>
      ) : null}
    </div>
  )
}
