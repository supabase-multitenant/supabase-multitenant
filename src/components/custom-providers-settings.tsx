'use client'

import { useCallback, useEffect, useState } from 'react'

import { CopyField } from '@/components/copy-field'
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
  authorization_url?: string
  token_url?: string
  userinfo_url?: string
  scopes?: string[]
  enabled?: boolean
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
  const [editing, setEditing] = useState<string | null>(null)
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
      setEditing(null)
      await load()
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Failed' })
    } finally {
      setBusy(false)
    }
  }

  function edit(p: CustomProvider) {
    setEditing(p.identifier)
    setMessage(null)
    setType(p.provider_type === 'oauth2' ? 'oauth2' : 'oidc')
    setForm({
      identifier: p.identifier,
      name: p.name,
      clientId: p.client_id,
      clientSecret: '',
      issuer: p.issuer ?? '',
      authorizationUrl: p.authorization_url ?? '',
      tokenUrl: p.token_url ?? '',
      userinfoUrl: p.userinfo_url ?? '',
      scopes: (p.scopes ?? []).join(' '),
    })
  }

  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const one = (identifier: string) => `${path}?identifier=${encodeURIComponent(identifier)}`

  function submit() {
    const scopes = form.scopes.split(/\s+/).filter(Boolean)
    if (!editing) return void send(path, json('POST', { ...form, type, scopes }), 'Provider added.')
    void send(one(editing), json('PATCH', { ...form, scopes: scopes.length ? scopes : undefined }), 'Provider saved.')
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
          <CopyField label="Callback URL" value={callbackUrl} />
        </div>
        {providers.map((p) => (
          <div key={p.identifier} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
            <div className="min-w-0 text-sm">
              <div className="font-medium">{p.name}</div>
              <div className="truncate text-muted-foreground">{p.identifier} · {p.provider_type} · {p.issuer ?? p.client_id}{p.enabled ? '' : ' · off'}</div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" disabled={busy} onClick={() => edit(p)}>
                Edit
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void send(one(p.identifier), json('PATCH', { enabled: !p.enabled }), `${p.name} ${p.enabled ? 'turned off' : 'turned on'}.`)}
              >
                {p.enabled ? 'Turn off' : 'Turn on'}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void send(one(p.identifier), { method: 'DELETE' }, `${p.name} removed.`)}>
                Remove
              </Button>
            </div>
          </div>
        ))}
        {!editing && PRESETS.map(({ label, ...preset }) => (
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
          <select id="custom_type" disabled={!!editing} className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={type} onChange={(e) => setType(e.target.value as 'oidc' | 'oauth2')}>
            <option value="oidc">OpenID Connect (discovered from the issuer)</option>
            <option value="oauth2">OAuth 2.0 (URLs given by hand)</option>
          </select>
        </div>
        {field('name', 'Name')}
        {editing ? <p className="text-sm text-muted-foreground">Editing {editing}. The identifier stays, so people keep their accounts.</p> : field('identifier', 'Identifier (custom:…)')}
        {field('clientId', 'Client ID')}
        {field('clientSecret', editing ? 'Client secret (empty keeps the current one)' : 'Client secret', true)}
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
        <div className="flex gap-2">
          <Button disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add provider'}
          </Button>
          {editing && (
            <Button
              variant="outline"
              onClick={() => {
                setEditing(null)
                setForm(EMPTY)
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
