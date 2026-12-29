'use client'

import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface CustomProvider {
  identifier: string
  name: string
  provider_type: string
  client_id: string
  issuer?: string
}

const EMPTY = { identifier: '', name: '', clientId: '', clientSecret: '', issuer: '', authorizationUrl: '', tokenUrl: '', userinfoUrl: '', scopes: '' }
type Field = keyof typeof EMPTY

/** Providers Supabase documents as custom ones: only the client ID and secret are left to fill in. */
const PRESETS = [{ label: 'Sign in with Claude', name: 'Claude', identifier: 'claude', issuer: 'https://identity.anthropic.com/users' }]

/** Any other OAuth 2.0 or OpenID Connect provider. The secret is write-only. */
export function CustomProvidersSettings({ projectId }: { projectId: string }) {
  const [providers, setProviders] = useState<CustomProvider[]>([])
  const [callbackUrl, setCallbackUrl] = useState('')
  const [type, setType] = useState<'oidc' | 'oauth2'>('oidc')
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const path = `/api/projects/${projectId}/auth/custom-providers`

  const load = useCallback(async () => {
    const response = await fetch(path)
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return setMessage({ ok: false, text: data.error ?? `Could not load (${response.status})` })
    setProviders(data.providers)
    setCallbackUrl(data.callbackUrl)
  }, [path])

  useEffect(() => {
    void load()
  }, [load])

  async function send(url: string, init: RequestInit, done: string) {
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch(url, init)
      const data = await response.json()
      if (!response.ok) return setMessage({ ok: false, text: data.error ?? `Failed (${response.status})` })
      setMessage({ ok: true, text: done })
      setForm(EMPTY)
      await load()
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Failed' })
    } finally {
      setBusy(false)
    }
  }

  const field = (name: Field, label: string, secret = false) => (
    <div>
      <Label htmlFor={`custom_${name}`}>{label}</Label>
      <Input
        id={`custom_${name}`}
        type={secret ? 'password' : 'text'}
        autoComplete="off"
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </div>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>🧩 Custom OAuth / OIDC providers</CardTitle>
        <CardDescription>
          Any provider not listed above. Apps sign in with the identifier, for example
          signInWithOAuth(&#123; provider: &apos;custom:my-idp&apos; &#125;).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {message && <div className={`rounded px-3 py-2 text-sm ${message.ok ? 'text-green-500' : 'text-red-500'}`}>{message.text}</div>}
        <div>
          <Label>Callback URL to register with the provider</Label>
          <Input readOnly value={callbackUrl} onFocus={(e) => e.target.select()} />
        </div>
        {providers.map((p) => (
          <div key={p.identifier} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
            <div className="min-w-0 text-sm">
              <div className="font-medium">{p.name}</div>
              <div className="truncate text-muted-foreground">{p.identifier} · {p.provider_type} · {p.issuer ?? p.client_id}</div>
            </div>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void send(`${path}?identifier=${encodeURIComponent(p.identifier)}`, { method: 'DELETE' }, `${p.name} removed.`)}
            >
              Remove
            </Button>
          </div>
        ))}
        {PRESETS.map(({ label, ...preset }) => (
          <Button
            key={preset.identifier}
            variant="outline"
            onClick={() => {
              setType('oidc')
              setForm({ ...EMPTY, ...preset })
            }}
          >
            {label}
          </Button>
        ))}
        <div>
          <Label htmlFor="custom_type">Type</Label>
          <select id="custom_type" className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={type} onChange={(e) => setType(e.target.value as 'oidc' | 'oauth2')}>
            <option value="oidc">OpenID Connect (discovered from the issuer)</option>
            <option value="oauth2">OAuth 2.0 (URLs given by hand)</option>
          </select>
        </div>
        {field('name', 'Name')}
        {field('identifier', 'Identifier (custom:…)')}
        {field('clientId', 'Client ID')}
        {field('clientSecret', 'Client secret', true)}
        {type === 'oidc' ? (
          field('issuer', 'Issuer URL')
        ) : (
          <>
            {field('authorizationUrl', 'Authorization URL')}
            {field('tokenUrl', 'Token URL')}
            {field('userinfoUrl', 'User info URL')}
          </>
        )}
        {field('scopes', 'Scopes, space separated (optional)')}
        <Button
          disabled={busy}
          onClick={() =>
            void send(path, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...form, type, scopes: form.scopes.split(/\s+/).filter(Boolean) }),
            }, 'Provider added.')
          }
        >
          {busy ? 'Saving…' : 'Add provider'}
        </Button>
      </CardContent>
    </Card>
  )
}
