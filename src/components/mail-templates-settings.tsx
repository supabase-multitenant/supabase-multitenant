'use client'

import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MAIL_KINDS } from '@/lib/mail-template-kinds'

interface Template {
  kind: string
  subject: string
  body: string
}

/** Own wording for the mails the auth service sends. */
export function MailTemplatesSettings({ projectId }: { projectId: string }) {
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [kind, setKind] = useState<string>(MAIL_KINDS[0].id)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const path = `/api/projects/${projectId}/mail-templates`

  function show(list: Template[], which: string) {
    setTemplates(list)
    setKind(which)
    const found = list.find((t) => t.kind === which)
    setSubject(found?.subject ?? '')
    setBody(found?.body ?? '')
  }

  useEffect(() => {
    void fetch(path).then(async (response) => {
      if (response.ok) show((await response.json()).templates, MAIL_KINDS[0].id)
    })
  }, [path])

  async function save(next: { subject: string; body: string }) {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const response = await fetch(path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, ...next }),
      })
      const data = await response.json()
      if (!response.ok) return setError(data.error ?? `Failed (${response.status})`)
      show(data.templates, kind)
      setNote('Saved.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  if (!templates) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>✉️ Email templates</CardTitle>
        <CardDescription>
          Leave a field empty for the default. Variables: {'{{ .ConfirmationURL }}, {{ .Token }}, {{ .TokenHash }}, {{ .SiteURL }}, {{ .Email }}, {{ .NewEmail }}, {{ .RedirectTo }}, {{ .Data }}'}.
          A body with a syntax error is replaced by the default mail, so send yourself a test.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="mail_kind">Mail</Label>
          <select
            id="mail_kind"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            value={kind}
            onChange={(e) => {
              setNote('')
              setError('')
              show(templates, e.target.value)
            }}
          >
            {MAIL_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
                {templates.some((t) => t.kind === k.id && (t.subject || t.body)) ? ' (changed)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="mail_subject">Subject</Label>
          <Input id="mail_subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mail_body">Body (HTML)</Label>
          <textarea
            id="mail_body"
            className="h-48 w-full rounded-md border bg-background px-3 py-2 font-mono text-xs"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        {error && <p className="text-sm text-red-500">{error}</p>}
        {note && <p className="text-sm text-green-500">{note}</p>}
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => void save({ subject, body })}>
            {busy ? 'Saving…' : 'Save template'}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void save({ subject: '', body: '' })}>
            Use the default
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
