'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

interface Status {
  enabled: boolean
  windows: { from: string; to: string }[]
  keptCopy: boolean
  restoring: boolean
}

/** Today's date and time as `datetime-local` wants it, in the reader's own zone. */
const local = (at: string) => {
  const date = new Date(at)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
}
const shown = (at: string) => new Date(at).toLocaleString()

export function ProjectPitr({ projectId, canSwitch, canRestore, canDelete }: { projectId: string; canSwitch: boolean; canRestore: boolean; canDelete: boolean }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [moment, setMoment] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const call = useCallback(
    async (label: string, init?: RequestInit) => {
      setBusy(label)
      setError('')
      setNotice('')
      try {
        const res = await fetch(`/api/projects/${projectId}/pitr`, init)
        const json = await res.json()
        if (!res.ok) throw new Error(json.error ?? 'That did not work')
        return json
      } catch (e) {
        setError(e instanceof Error ? e.message : 'That did not work')
        return null
      } finally {
        setBusy('')
      }
    },
    [projectId]
  )
  const load = useCallback(async () => {
    const json = await call('load')
    if (json) setStatus(json)
  }, [call])
  useEffect(() => void load(), [load])

  async function toggle() {
    if (!status) return
    if (status.enabled && !confirm('Stop keeping the log? Times after now can no longer be restored.')) return
    const json = await call('toggle', { method: 'PUT', body: JSON.stringify({ enabled: !status.enabled }) })
    if (json) setStatus(json)
  }

  async function restore() {
    const time = new Date(moment).toISOString()
    if (!confirm(`Put the database back to ${shown(time)}? Everything written after that moment leaves the database, and the project is offline while it happens. Stored files are not changed.`)) return
    const json = await call('restore', { method: 'POST', body: JSON.stringify({ time }) })
    await load()
    if (json) setNotice(`The database is as it was on ${shown(json.restoredTo)}.`)
  }

  async function discard() {
    if (!confirm('Delete the copy of the database kept from before the last restore?')) return
    const json = await call('discard', { method: 'DELETE' })
    if (json) setStatus(json)
  }

  const windows = status?.windows ?? []
  return (
    <section className="rounded-xl border border-border bg-card px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold uppercase tracking-wide text-muted-foreground">Point in time</h2>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {status && canSwitch ? (
          <button onClick={() => void toggle()} disabled={Boolean(busy)} className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50">
            {status.enabled ? 'Switch off' : 'Switch on'}
          </button>
        ) : null}
      </div>
      {status ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {status.enabled
            ? 'On: the database can be put back to a moment in the ranges below. The log is kept for 14 days.'
            : 'Off: only the backups below can be restored. Switching on takes a copy first, which can take a few minutes.'}
        </p>
      ) : null}
      {windows.length ? (
        <ul className="mt-2 text-xs text-muted-foreground">
          {windows.map((w) => (
            <li key={w.from}>
              {shown(w.from)} to {shown(w.to)}
            </li>
          ))}
        </ul>
      ) : null}
      {canRestore && windows.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="datetime-local"
            step={1}
            aria-label="Moment to restore to"
            value={moment}
            min={local(windows[0].from)}
            max={local(windows[windows.length - 1].to)}
            onChange={(e) => setMoment(e.target.value)}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
          <button onClick={() => void restore()} disabled={!moment || Boolean(busy)} className="rounded-md border border-border px-3 py-1.5 text-sm hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50">
            {busy === 'restore' ? 'Restoring…' : 'Restore to this moment'}
          </button>
        </div>
      ) : null}
      {status?.keptCopy && canDelete ? (
        <p className="mt-3 text-xs text-muted-foreground">
          The database from before the last restore is still on disk.{' '}
          <button onClick={() => void discard()} disabled={Boolean(busy)} className="underline hover:text-foreground">
            Delete it
          </button>
        </p>
      ) : null}
      {error ? <p className="mt-2 text-sm text-red-400">{error}</p> : null}
      {notice ? <p className="mt-2 text-sm text-emerald-400">{notice}</p> : null}
    </section>
  )
}
