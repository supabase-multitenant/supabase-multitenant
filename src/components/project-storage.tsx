'use client'

import { useCallback, useEffect, useState } from 'react'

interface Group {
  name: string
  services: string[]
  optional: boolean
}
interface Bucket {
  name: string
  public: boolean
}
interface Obj {
  name: string
  size: number | null
  publicUrl: string
}

/** Turn optional services on or off (#148), from the project page. */
export function ProjectServices({ projectId, canDeploy }: { projectId: string; canDeploy: boolean }) {
  const [groups, setGroups] = useState<Group[]>([])
  const [enabled, setEnabled] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/services`)
    const j = await r.json().catch(() => ({}))
    if (j.groups) setGroups(j.groups)
    if (j.enabled) setEnabled(j.enabled)
    if (!r.ok) setError(j.error ?? 'Could not read services')
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  async function toggle(name: string) {
    const next = enabled.includes(name) ? enabled.filter((g) => g !== name) : [...enabled, name]
    setBusy(name)
    setError(null)
    const r = await fetch(`/api/projects/${projectId}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groups: next }),
    })
    const j = await r.json().catch(() => ({}))
    setBusy(null)
    if (!r.ok) return setError(j.error ?? 'Could not change services')
    setEnabled(j.enabled)
  }

  return (
    <section className="mt-6 rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Services</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Turning a service off stops its containers and keeps its data.
        </p>
      </div>
      <ul className="divide-y divide-border">
        {groups.map((g) => (
          <li key={g.name} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <span>
              <span className="font-medium capitalize text-foreground">{g.name}</span>
              <span className="ml-2 text-xs text-muted-foreground">{g.services.join(', ')}</span>
            </span>
            {g.optional ? (
              <button
                disabled={!canDeploy || busy !== null}
                onClick={() => void toggle(g.name)}
                className={`rounded-full border px-3 py-1 text-xs disabled:opacity-50 ${
                  enabled.includes(g.name)
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-border text-muted-foreground'
                }`}
              >
                {busy === g.name ? 'Applying…' : enabled.includes(g.name) ? 'On' : 'Off'}
              </button>
            ) : (
              <span className="text-xs text-muted-foreground">Always on</span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="px-5 pb-3 text-xs text-red-400">{error}</p>}
    </section>
  )
}

/** Buckets, upload and public URLs (#156). */
export function ProjectStorage({ projectId, canDeploy }: { projectId: string; canDeploy: boolean }) {
  const [buckets, setBuckets] = useState<Bucket[] | null>(null)
  const [bucket, setBucket] = useState('')
  const [objects, setObjects] = useState<Obj[]>([])
  const [newName, setNewName] = useState('')
  const [newPublic, setNewPublic] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadBuckets = useCallback(async () => {
    const r = await fetch(`/api/projects/${projectId}/storage/buckets`)
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      setBuckets(null)
      return setError(j.error ?? 'Storage is not available')
    }
    setError(null)
    setBuckets(j.buckets)
    setBucket((b) => b || j.buckets[0]?.name || '')
  }, [projectId])

  const loadObjects = useCallback(async () => {
    if (!bucket) return setObjects([])
    const r = await fetch(`/api/projects/${projectId}/storage/objects?bucket=${encodeURIComponent(bucket)}`)
    const j = await r.json().catch(() => ({}))
    setObjects(r.ok ? j.objects : [])
  }, [projectId, bucket])

  useEffect(() => {
    void loadBuckets()
  }, [loadBuckets])
  useEffect(() => {
    void loadObjects()
  }, [loadObjects])

  async function createBucket() {
    setBusy(true)
    const r = await fetch(`/api/projects/${projectId}/storage/buckets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName, public: newPublic }),
    })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return setError(j.error ?? 'Bucket not created')
    setNewName('')
    setBucket(newName)
    await loadBuckets()
  }

  async function upload(file: File) {
    setBusy(true)
    const form = new FormData()
    form.set('bucket', bucket)
    form.set('file', file)
    const r = await fetch(`/api/projects/${projectId}/storage/objects`, { method: 'POST', body: form })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return setError(j.error ?? 'Upload failed')
    await loadObjects()
  }

  const isPublic = buckets?.find((b) => b.name === bucket)?.public

  return (
    <section className="mt-6 rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Storage</h2>
      </div>
      <div className="space-y-3 px-5 py-4 text-sm">
        {buckets === null ? (
          <p className="text-muted-foreground">{error ?? 'Loading…'} Turn the storage service on above.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="rounded-md border border-border bg-background px-2 py-1.5"
                value={bucket}
                onChange={(e) => setBucket(e.target.value)}
              >
                {buckets.length === 0 && <option value="">No buckets yet</option>}
                {buckets.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name} {b.public ? '(public)' : '(private)'}
                  </option>
                ))}
              </select>
              {canDeploy && bucket && (
                <label className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-xs">
                  {busy ? 'Uploading…' : 'Upload file'}
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
                  />
                </label>
              )}
            </div>
            {canDeploy && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="rounded-md border border-border bg-background px-2 py-1.5 font-mono"
                  placeholder="new-bucket"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value.trim().toLowerCase())}
                />
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  <input type="checkbox" checked={newPublic} onChange={(e) => setNewPublic(e.target.checked)} />
                  public
                </label>
                <button
                  disabled={busy || !newName}
                  onClick={() => void createBucket()}
                  className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground disabled:opacity-50"
                >
                  Create bucket
                </button>
              </div>
            )}
            <ul className="divide-y divide-border rounded-md border border-border">
              {objects.length === 0 && <li className="px-3 py-2 text-muted-foreground">No files in this bucket.</li>}
              {objects.map((o) => (
                <li key={o.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="font-mono">{o.name}</span>
                  <span className="text-xs text-muted-foreground">{o.size ?? '?'} B</span>
                  {isPublic && (
                    <a className="text-xs text-brand hover:underline" href={o.publicUrl} target="_blank" rel="noreferrer">
                      Public URL
                    </a>
                  )}
                </li>
              ))}
            </ul>
            {error && <p className="text-xs text-red-400">{error}</p>}
          </>
        )}
      </div>
    </section>
  )
}
