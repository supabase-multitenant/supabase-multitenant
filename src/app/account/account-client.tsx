'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, KeyRound, Loader2, Plus, Trash2 } from 'lucide-react'

/**
 * Account settings for the signed-in person.
 *
 * Three sections, each backed by a real endpoint:
 *  - Profile      -> PATCH /api/account
 *  - Password     -> POST  /api/account/password (current password required)
 *  - Access tokens-> GET/POST /api/tokens, DELETE /api/tokens/:id
 *
 * The token section is only rendered for system administrators, because that is who the API
 * issues platform tokens to. Nothing here is shown disabled-but-clickable: a control that cannot
 * act is not rendered, and an endpoint answers what the UI claims.
 */

interface TokenRow {
  id: string
  name: string
  prefix: string
  scope: string
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  revokedAt: string | null
}

interface AccountUser {
  name: string | null
  email: string
  role: string
  createdAt: string
  hasPassword: boolean
  oauthProviders: string[]
}

const inputClass =
  'w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:opacity-60 sm:w-80'

function formatDate(value: string | null | undefined): string | null {
  if (!value) return null
  return new Date(value).toISOString().slice(0, 10)
}

/** Clipboard write with a fallback: the panel is sometimes reached over plain HTTP, where the
 *  async clipboard API does not exist. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to the textarea approach
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function providerLabel(provider: string): string {
  if (provider === 'google') return 'Google'
  if (provider === 'github') return 'GitHub'
  return provider
}

export function AccountClient({
  user,
  canManageTokens,
  minPasswordLength,
}: {
  user: AccountUser
  canManageTokens: boolean
  minPasswordLength: number
}) {
  return (
    <div>
      <h1 className="text-2xl font-semibold text-foreground">Account</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Your own profile and credentials. These settings are not scoped to an organization.
      </p>

      <ProfileSection user={user} />
      <PasswordSection user={user} minPasswordLength={minPasswordLength} />
      <TokensSection enabled={canManageTokens} />
    </div>
  )
}

function ProfileSection({ user }: { user: AccountUser }) {
  const router = useRouter()
  const [name, setName] = useState(user.name ?? '')
  const [savedName, setSavedName] = useState(user.name ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save() {
    if (saving || name === savedName) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Could not save your name')
      setSavedName(body.user?.name ?? '')
      setNotice('Your name has been saved.')
      // Re-render the server components so the account menu in the top bar shows the new name.
      router.refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save your name')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-8">
      <h2 className="text-lg font-medium text-foreground">Profile</h2>
      <div className="mt-4 divide-y divide-border rounded-lg border border-border bg-surface">
        <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <label htmlFor="account-name" className="text-sm text-foreground">
            Display name
          </label>
          <input
            id="account-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="No name set"
            disabled={saving}
            className={inputClass}
          />
        </div>

        <div className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="text-sm text-foreground">Email address</span>
            <p className="text-xs text-muted-foreground">
              Used to sign in. Changing it needs a new address verified first, so it is not editable
              here.
            </p>
          </div>
          <div className="w-full truncate rounded-md border border-input bg-muted px-3 py-2 text-sm text-muted-foreground sm:w-80">
            {user.email}
          </div>
        </div>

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
            disabled={saving || name === savedName}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-brand-foreground disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Save
          </button>
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="mt-2 text-sm text-emerald-500">{notice}</p> : null}
    </section>
  )
}

function PasswordSection({
  user,
  minPasswordLength,
}: {
  user: AccountUser
  minPasswordLength: number
}) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword
  const tooShort = newPassword.length > 0 && newPassword.length < minPasswordLength
  const canSubmit =
    !submitting &&
    currentPassword.length > 0 &&
    newPassword.length >= minPasswordLength &&
    confirmPassword === newPassword

  async function submit() {
    if (!canSubmit) return
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/account/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Could not change your password')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setNotice(body.message ?? 'Your password has been changed.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not change your password')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="mt-12">
      <h2 className="text-lg font-medium text-foreground">Password</h2>
      {user.hasPassword ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            Changing your password asks for the current one first, so an open session alone cannot
            lock you out.
          </p>
          <div className="mt-4 space-y-4 rounded-lg border border-border bg-surface p-5">
            <div className="space-y-1">
              <label htmlFor="current-password" className="block text-sm text-foreground">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                disabled={submitting}
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-password" className="block text-sm text-foreground">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={submitting}
                className={inputClass}
              />
              <p className={`text-xs ${tooShort ? 'text-destructive' : 'text-muted-foreground'}`}>
                At least {minPasswordLength} characters.
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor="confirm-password" className="block text-sm text-foreground">
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={submitting}
                className={inputClass}
              />
              {mismatch ? (
                <p className="text-xs text-destructive">The two passwords do not match.</p>
              ) : null}
            </div>
            <div>
              <button
                type="button"
                onClick={submit}
                disabled={!canSubmit}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-brand-foreground disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Change password
              </button>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            {notice ? <p className="text-sm text-emerald-500">{notice}</p> : null}
          </div>
        </>
      ) : (
        <p className="mt-3 rounded-lg border border-border bg-surface px-5 py-4 text-sm text-muted-foreground">
          This account signs in with{' '}
          {user.oauthProviders.length > 0
            ? user.oauthProviders.map(providerLabel).join(' or ')
            : 'an external provider'}
          , so it has no password to change. Use that provider to sign in.
        </p>
      )}
    </section>
  )
}

function TokensSection({ enabled }: { enabled: boolean }) {
  const [tokens, setTokens] = useState<TokenRow[]>([])
  const [loading, setLoading] = useState(enabled)
  const [loadError, setLoadError] = useState('')

  const [name, setName] = useState('')
  const [scope, setScope] = useState('admin')
  const [expiresInDays, setExpiresInDays] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  const [newToken, setNewToken] = useState<{ token: string; name: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [revokeError, setRevokeError] = useState('')

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    ;(async () => {
      try {
        const response = await fetch('/api/tokens')
        const body = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(body.error ?? 'Could not load your tokens')
        if (!cancelled) setTokens(body.tokens ?? [])
      } catch (caught) {
        if (!cancelled) {
          setLoadError(caught instanceof Error ? caught.message : 'Could not load your tokens')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [enabled])

  async function create() {
    const trimmed = name.trim()
    if (!trimmed || creating) return
    setCreating(true)
    setCreateError('')
    setNewToken(null)
    setCopied(false)
    try {
      const response = await fetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          scope,
          ...(expiresInDays ? { expiresInDays: Number(expiresInDays) } : {}),
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Could not create the token')

      setNewToken({ token: body.token, name: body.name })
      setTokens((current) => [
        {
          id: body.id,
          name: body.name,
          prefix: body.prefix,
          scope: body.scope,
          createdAt: body.createdAt,
          lastUsedAt: null,
          expiresAt: body.expiresAt ?? null,
          revokedAt: null,
        },
        ...current,
      ])
      setName('')
    } catch (caught) {
      setCreateError(caught instanceof Error ? caught.message : 'Could not create the token')
    } finally {
      setCreating(false)
    }
  }

  async function revoke(id: string) {
    if (revokingId) return
    setRevokingId(id)
    setRevokeError('')
    try {
      const response = await fetch(`/api/tokens/${id}`, { method: 'DELETE' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Could not revoke the token')
      const revokedAt = new Date().toISOString()
      setTokens((current) =>
        current.map((token) => (token.id === id ? { ...token, revokedAt } : token))
      )
      setConfirmingId(null)
    } catch (caught) {
      setRevokeError(caught instanceof Error ? caught.message : 'Could not revoke the token')
    } finally {
      setRevokingId(null)
    }
  }

  if (!enabled) {
    return (
      <section className="mt-12">
        <h2 className="text-lg font-medium text-foreground">Access tokens</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Platform access tokens are available to system administrators.
        </p>
      </section>
    )
  }

  const active = tokens.filter((token) => !token.revokedAt)
  const revoked = tokens.filter((token) => token.revokedAt)

  return (
    <section className="mt-12">
      <h2 className="text-lg font-medium text-foreground">Access tokens</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        A token lets a script or an agent act as you without your password. The secret is shown once,
        when it is created, and only its hash is stored.
      </p>

      <div className="mt-4 rounded-lg border border-border bg-surface p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1 space-y-1">
            <label htmlFor="token-name" className="block text-sm text-foreground">
              Name
            </label>
            <input
              id="token-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="For example: backup script"
              disabled={creating}
              className={inputClass}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="token-scope" className="block text-sm text-foreground">
              Scope
            </label>
            <select
              id="token-scope"
              value={scope}
              onChange={(event) => setScope(event.target.value)}
              disabled={creating}
              className={inputClass}
            >
              <option value="read">read — inspect only</option>
              <option value="write">write — change configuration</option>
              <option value="admin">admin — full access, including project data</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="token-expiry" className="block text-sm text-foreground">
              Expires
            </label>
            <select
              id="token-expiry"
              value={expiresInDays}
              onChange={(event) => setExpiresInDays(event.target.value)}
              disabled={creating}
              className={inputClass}
            >
              <option value="">Never</option>
              <option value="30">In 30 days</option>
              <option value="90">In 90 days</option>
              <option value="365">In a year</option>
            </select>
          </div>
          <button
            type="button"
            onClick={create}
            disabled={creating || !name.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-brand px-3 py-2 text-sm font-medium text-brand-foreground disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Create token
          </button>
        </div>
        {createError ? <p className="mt-3 text-sm text-destructive">{createError}</p> : null}

        {newToken ? (
          <div className="mt-4 rounded-md border border-emerald-500/40 bg-emerald-500/5 p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-foreground">
              <KeyRound className="h-4 w-4" /> Token “{newToken.name}” created
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Copy it now. It cannot be shown again — a lost token is replaced, not recovered.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
                {newToken.token}
              </code>
              <button
                type="button"
                onClick={async () => {
                  if (await copyText(newToken.token)) {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1500)
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-xs hover:bg-accent"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setNewToken(null)}
              className="mt-3 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              I have stored it — hide it
            </button>
          </div>
        ) : null}
      </div>

      <div className="mt-6">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading tokens…
          </p>
        ) : loadError ? (
          <p className="text-sm text-destructive">{loadError}</p>
        ) : tokens.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have no access tokens.</p>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border bg-surface">
            {active.map((token) => (
              <TokenRowView
                key={token.id}
                token={token}
                confirming={confirmingId === token.id}
                revoking={revokingId === token.id}
                onAsk={() => {
                  setConfirmingId(token.id)
                  setRevokeError('')
                }}
                onCancel={() => setConfirmingId(null)}
                onRevoke={() => revoke(token.id)}
              />
            ))}
            {active.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">No active tokens.</p>
            ) : null}
            {revoked.length > 0 ? (
              <div className="space-y-1 px-5 py-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Revoked</p>
                {revoked.map((token) => (
                  <p key={token.id} className="text-sm text-muted-foreground">
                    {token.name}{' '}
                    <span className="font-mono text-xs">{token.prefix}</span> — revoked{' '}
                    {formatDate(token.revokedAt)}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        )}
        {revokeError ? <p className="mt-2 text-sm text-destructive">{revokeError}</p> : null}
      </div>
    </section>
  )
}

function TokenRowView({
  token,
  confirming,
  revoking,
  onAsk,
  onCancel,
  onRevoke,
}: {
  token: TokenRow
  confirming: boolean
  revoking: boolean
  onAsk: () => void
  onCancel: () => void
  onRevoke: () => void
}) {
  const created = formatDate(token.createdAt)
  const lastUsed = formatDate(token.lastUsedAt)
  const expires = formatDate(token.expiresAt)

  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm text-foreground">
          {token.name}
          <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
            {token.scope}
          </span>
        </p>
        <p className="mt-1 truncate font-mono text-xs text-muted-foreground">{token.prefix}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Created {created}
          {lastUsed ? ` · last used ${lastUsed}` : ' · never used'}
          {expires ? ` · expires ${expires}` : ' · does not expire'}
        </p>
      </div>

      {confirming ? (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onRevoke}
            disabled={revoking}
            className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground disabled:opacity-50"
          >
            {revoking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Confirm revoke
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={revoking}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onAsk}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Trash2 className="h-3.5 w-3.5" /> Revoke
        </button>
      )}
    </div>
  )
}
