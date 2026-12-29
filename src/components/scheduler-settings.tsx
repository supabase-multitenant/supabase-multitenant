'use client'

import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/** Scheduled jobs (pg_cron) and HTTP calls from the database (pg_net). New projects have both. */
export function SchedulerSettings({ projectId }: { projectId: string }) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(0)
  const [sendQueued, setSendQueued] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const path = `/api/projects/${projectId}/scheduler`

  useEffect(() => {
    void fetch(path).then(async (response) => {
      if (!response.ok) return
      const data = await response.json()
      setEnabled(data.enabled)
      setWaiting(data.waiting)
    })
  }, [path])

  async function enable() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sendQueued }),
      })
      const data = await response.json()
      if (!response.ok) return setError(data.error ?? `Failed (${response.status})`)
      setEnabled(data.enabled)
      if (data.dropped) setNote(`${data.dropped} waiting call(s) dropped.`)
      if (data.sent) setNote(`${data.sent} waiting call(s) are being sent.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>⏰ Scheduled jobs</CardTitle>
        <CardDescription>
          Run SQL or call an Edge Function on a schedule, and send database webhooks. Create and manage jobs in Studio under
          Integrations → Cron.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <p className="text-sm text-red-500">{error}</p>}
        {enabled === true && <p className="text-sm text-green-500">Available on this project.</p>}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        {enabled === false && (
          <>
            <p className="text-sm text-muted-foreground">Turning this on restarts the database; the app is unavailable for a few seconds.</p>
            {waiting > 0 && (
              <div className="space-y-1 text-sm">
                <p className="text-yellow-500">
                  {waiting} HTTP call(s) from this database were queued and never sent. They may be old; they
                  will be dropped.
                </p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={sendQueued} onChange={(e) => setSendQueued(e.target.checked)} />
                  Send them all instead
                </label>
              </div>
            )}
            <Button disabled={busy} onClick={() => void enable()}>
              {busy ? 'Restarting the database…' : 'Turn on scheduled jobs'}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
