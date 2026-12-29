'use client'

import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Site URL and the redirect URLs a sign-in may return to. */
export function AuthUrlsSettings({ projectId }: { projectId: string }) {
  const [siteUrl, setSiteUrl] = useState('')
  const [list, setList] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetch(`/api/projects/${projectId}/auth/urls`).then(async (response) => {
      if (!response.ok || cancelled) return
      const data = await response.json()
      setSiteUrl(data.siteUrl)
      setList(data.redirectUrls.join('\n'))
    })
    return () => {
      cancelled = true
    }
  }, [projectId])

  async function save() {
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/projects/${projectId}/auth/urls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteUrl, redirectUrls: list.split('\n').map((u) => u.trim()).filter(Boolean) }),
      })
      const data = await response.json()
      if (!response.ok) return setMessage({ ok: false, text: data.error ?? `Could not save (${response.status})` })
      setList(data.redirectUrls.join('\n'))
      setMessage({ ok: true, text: 'Saved. The auth service was restarted.' })
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Could not save' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>↩️ URL configuration</CardTitle>
        <CardDescription>
          Sign-in only returns people to the site URL or to an address on this list. One per line; `*` and
          `**` wildcards work, as do app schemes such as myapp://callback.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {message && <div className={`rounded px-3 py-2 text-sm ${message.ok ? 'text-green-500' : 'text-red-500'}`}>{message.text}</div>}
        <div>
          <Label htmlFor="auth_site_url">Site URL</Label>
          <Input id="auth_site_url" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="auth_redirects">Redirect URLs</Label>
          <textarea
            id="auth_redirects"
            className="min-h-28 w-full rounded-md border bg-transparent px-3 py-2 font-mono text-sm"
            value={list}
            onChange={(e) => setList(e.target.value)}
          />
        </div>
        <Button onClick={() => void save()} disabled={busy || !siteUrl}>
          {busy ? 'Saving…' : 'Save URLs'}
        </Button>
      </CardContent>
    </Card>
  )
}
