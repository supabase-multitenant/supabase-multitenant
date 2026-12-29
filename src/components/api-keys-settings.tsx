'use client'

import { useCallback, useEffect, useState } from 'react'

import { CopyField } from '@/components/copy-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'

interface State {
  signingKeys: boolean
  publishableKey: string
  secretKey: string
}

type Kind = 'publishable' | 'secret'

/** Publishable and secret API keys, and asymmetric session signing. Legacy keys keep working. */
export function ApiKeysSettings({ projectId }: { projectId: string }) {
  const [state, setState] = useState<State | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const path = `/api/projects/${projectId}/api-keys`

  const load = useCallback(
    async (reveal: boolean) => {
      const response = await fetch(reveal ? `${path}?reveal=1` : path)
      const data = await response.json().catch(() => ({}))
      if (!response.ok) return setMessage({ ok: false, text: data.error ?? `Could not load (${response.status})` })
      setState(data)
      setRevealed(reveal)
    },
    [path]
  )

  useEffect(() => {
    void load(false)
  }, [load])

  async function send(url: string, init: RequestInit, done: string) {
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch(url, init)
      const data = await response.json()
      if (!response.ok) return setMessage({ ok: false, text: data.error ?? `Failed (${response.status})` })
      setState(data)
      setRevealed(false)
      setMessage({ ok: true, text: done })
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Failed' })
    } finally {
      setBusy(false)
    }
  }

  const post = (kind?: Kind): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(kind ? { kind } : {}),
  })

  const row = (kind: Kind, label: string, value: string) => (
    <div className="space-y-1">
      <Label>{label}</Label>
      {value ? <CopyField label={label} value={value} /> : <p className="text-sm text-muted-foreground">Removed.</p>}
      <div className="flex gap-2">
        {kind === 'secret' && value && (
          <Button variant="outline" disabled={busy} onClick={() => void load(!revealed)}>
            {revealed ? 'Hide' : 'Reveal'}
          </Button>
        )}
        <Button variant="outline" disabled={busy} onClick={() => void send(path, post(kind), `New ${kind} key made. The old one no longer works.`)}>
          {value ? 'Replace' : 'Create'}
        </Button>
        {value && (
          <Button variant="outline" disabled={busy} onClick={() => void send(`${path}?kind=${kind}`, { method: 'DELETE' }, `The ${kind} key no longer works.`)}>
            Remove
          </Button>
        )}
      </div>
    </div>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>🔏 API keys and signing keys</CardTitle>
        <CardDescription>
          Publishable and secret keys (sb_…), and sessions signed with an ES256 key that apps can check
          against /auth/v1/.well-known/jwks.json. The anon and service_role keys keep working, and
          nobody is signed out.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {message && <div className={`rounded px-3 py-2 text-sm ${message.ok ? 'text-green-500' : 'text-red-500'}`}>{message.text}</div>}
        {state && !state.signingKeys && (
          <Button disabled={busy} onClick={() => void send(path, post(), 'The new keys are on.')}>
            {busy ? 'Restarting the services…' : 'Turn on new keys'}
          </Button>
        )}
        {state?.signingKeys && (
          <>
            {row('publishable', 'Publishable key (safe in apps)', state.publishableKey)}
            {row('secret', 'Secret key (servers only)', state.secretKey)}
          </>
        )}
      </CardContent>
    </Card>
  )
}
