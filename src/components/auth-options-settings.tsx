'use client'

import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AUTH_FIELDS, type AuthField } from '@/lib/auth-settings-fields'

const GROUPS = [...new Set(AUTH_FIELDS.map((field) => field.group))]
const SELECT = 'w-full rounded-md border bg-background px-3 py-2 text-sm'

/** Sign-up, password, session, CAPTCHA, rate limit, phone, security mail and hook settings. */
export function AuthOptionsSettings({ projectId }: { projectId: string }) {
  const [saved, setSaved] = useState<Record<string, string> | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [secretsSet, setSecretsSet] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const path = `/api/projects/${projectId}/auth-options`

  function show(data: { values: Record<string, string>; secretsSet: string[] }) {
    setSaved(data.values)
    setValues(data.values)
    setSecretsSet(data.secretsSet)
  }

  useEffect(() => {
    void fetch(path).then(async (response) => {
      if (response.ok) show(await response.json())
    })
  }, [path])

  const changed = saved ? Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== saved[key])) : {}

  async function save(send: Record<string, string | null>) {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const response = await fetch(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: send }) })
      const data = await response.json()
      if (!response.ok) return setError(data.error ?? `Failed (${response.status})`)
      show(data)
      setNote('Saved. The sign-in service restarted with these settings.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  function control(field: AuthField) {
    const value = values[field.key] ?? ''
    const set = (next: string) => setValues((all) => ({ ...all, [field.key]: next }))
    if (field.type === 'bool' || field.type === 'choice') {
      const options: Array<[string, string]> = field.type === 'bool' ? [['true', 'On'], ['false', 'Off']] : field.options!
      return (
        <select id={field.key} className={SELECT} value={value} onChange={(e) => set(e.target.value)}>
          <option value="">Default</option>
          {options.map(([option, label]) => (
            <option key={option} value={option}>
              {label}
            </option>
          ))}
        </select>
      )
    }
    const stored = secretsSet.includes(field.key)
    return (
      <div className="flex gap-2">
        <Input
          id={field.key}
          type={field.type === 'secret' ? 'password' : 'text'}
          autoComplete="off"
          value={value}
          placeholder={stored ? 'Stored. Leave empty to keep it' : field.hint}
          onChange={(e) => set(e.target.value)}
        />
        {stored && (
          <Button variant="outline" disabled={busy} onClick={() => void save({ [field.key]: null })}>
            Remove
          </Button>
        )}
      </div>
    )
  }

  if (!saved) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>🔐 Sign-in settings</CardTitle>
        <CardDescription>
          &quot;Default&quot; leaves the service&apos;s own behaviour. A hook function in the database needs{' '}
          <code>grant execute</code> to <code>supabase_auth_admin</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {GROUPS.map((group) => (
          <details key={group} className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">{group}</summary>
            <div className="mt-3 space-y-3">
              {AUTH_FIELDS.filter((field) => field.group === group).map((field) => (
                <div key={field.key} className="space-y-1">
                  <Label htmlFor={field.key}>{field.label}</Label>
                  {control(field)}
                  {field.hint && field.type !== 'text' && <p className="text-xs text-muted-foreground">{field.hint}</p>}
                </div>
              ))}
            </div>
          </details>
        ))}
        {error && <p className="text-sm text-red-500">{error}</p>}
        {note && <p className="text-sm text-green-500">{note}</p>}
        <Button disabled={busy || Object.keys(changed).length === 0} onClick={() => void save(changed)}>
          {busy ? 'Saving…' : 'Save sign-in settings'}
        </Button>
      </CardContent>
    </Card>
  )
}
