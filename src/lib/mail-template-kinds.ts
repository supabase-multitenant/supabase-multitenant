/** The mails the auth service sends, and the settings each one reads. No server code: the form uses it. */
export const MAIL_KINDS = [
  { id: 'confirmation', label: 'Confirm sign-up' },
  { id: 'invite', label: 'Invite user' },
  { id: 'magic_link', label: 'Magic link' },
  { id: 'email_change', label: 'Change e-mail address' },
  { id: 'recovery', label: 'Reset password' },
  { id: 'reauthentication', label: 'Reauthentication' },
  // Security mails; each is sent only when switched on under the sign-in settings.
  { id: 'password_changed_notification', label: 'Password changed' },
  { id: 'email_changed_notification', label: 'E-mail address changed' },
  { id: 'phone_changed_notification', label: 'Phone number changed' },
  { id: 'identity_linked_notification', label: 'Sign-in method linked' },
  { id: 'identity_unlinked_notification', label: 'Sign-in method removed' },
  { id: 'mfa_factor_enrolled_notification', label: 'Second factor added' },
  { id: 'mfa_factor_unenrolled_notification', label: 'Second factor removed' },
] as const

export type MailKind = (typeof MAIL_KINDS)[number]['id']

export const isMailKind = (kind: string): kind is MailKind => MAIL_KINDS.some((k) => k.id === kind)

export const mailKeys = (kind: MailKind) => ({
  subject: `GOTRUE_MAILER_SUBJECTS_${kind.toUpperCase()}`,
  template: `GOTRUE_MAILER_TEMPLATES_${kind.toUpperCase()}`,
})

/** Says what is wrong, because the auth service would only fall back to its default without a word. */
export function templateError(subject: string, body: string): string | null {
  if (subject.length > 200 || /[\r\n]/.test(subject)) return 'The subject is one line of at most 200 characters'
  if (body.length > 100_000) return 'The body is limited to 100 000 characters'
  for (const [name, text] of [['subject', subject], ['body', body]]) {
    const rest = text.replace(/\{\{[^{}]*\}\}/g, '')
    if (rest.includes('{{') || rest.includes('}}')) return `The ${name} has a {{ or }} without its partner`
  }
  return null
}

/** Make the `auth` service pass the settings through. Adds only the lines that are missing. */
export function ensureMailTemplateEnv(compose: string): string {
  const service = compose.match(/^([ \t]*)auth:[ \t]*$/m)
  if (!service) throw new Error('The compose file has no auth service')
  const start = (service.index ?? 0) + service[0].length
  const end = compose.slice(start).match(new RegExp(`\\n${service[1]}\\S|\\n\\S`))
  const block = compose.slice(start, end?.index === undefined ? compose.length : start + end.index)
  const environment = block.match(/^([ \t]*)environment:[ \t]*$/m)
  if (!environment) throw new Error('The auth service has no environment block')
  const lines = MAIL_KINDS.flatMap(({ id }) => Object.values(mailKeys(id)))
    .filter((name) => !new RegExp(`^[ \\t]*${name}:`, 'm').test(block))
    .map((name) => `\n${environment[1]}  ${name}: \${${name}:-}`)
  const at = start + (environment.index ?? 0) + environment[0].length
  return compose.slice(0, at) + lines.join('') + compose.slice(at)
}
