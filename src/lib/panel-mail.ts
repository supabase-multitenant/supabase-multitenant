import nodemailer from 'nodemailer'

/**
 * The panel's own outgoing mail: invitations and password resets.
 *
 * It uses the operator's single platform SMTP account (`PLATFORM_SMTP_*`), the same one every
 * project's auth mail uses, rather than a second configuration an operator would have to keep in
 * step. `src/lib/email.ts` used to read its own `SMTP_*` variables and nothing imported it, so no
 * invitation or reset was ever delivered by mail (#155, #138).
 *
 * Copy-link behaviour is deliberate and kept: with no SMTP configured the routes return the link
 * instead of mailing it, which is what local development and a fresh install need.
 */

export interface PanelMailConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
  senderName: string
}

/** The transport settings, or null when the platform SMTP account is not fully configured. */
export function panelMailConfig(env: Record<string, string | undefined> = process.env): PanelMailConfig | null {
  const host = env.PLATFORM_SMTP_HOST?.trim()
  const port = Number(env.PLATFORM_SMTP_PORT?.trim())
  const user = env.PLATFORM_SMTP_USER?.trim()
  const pass = env.PLATFORM_SMTP_PASS
  const from = env.PLATFORM_SMTP_FROM?.trim()
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return null
  if (!user || !pass || !from) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) return null

  return {
    host,
    port,
    // SMTP submission on 465 is implicit TLS; 587 upgrades with STARTTLS.
    secure: port === 465,
    user,
    pass,
    from,
    senderName: env.PLATFORM_SMTP_SENDER_NAME?.trim() || 'Supabase Multitenant',
  }
}

export function panelMailConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return panelMailConfig(env) !== null
}

function transportFor(config: PanelMailConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    // A stuck SMTP conversation must not hold a request open.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
}

export interface SentMail {
  /** The provider's message id, when it returns one (Resend does). */
  id: string | null
}

/**
 * Send one message through the platform account.
 *
 * Failures are thrown, never swallowed: an invitation that silently never arrives is worse than a
 * visible "could not send", because the inviter believes the teammate was told.
 */
export async function sendPanelMail(input: {
  to: string
  subject: string
  text: string
  html: string
  env?: Record<string, string | undefined>
}): Promise<SentMail> {
  const config = panelMailConfig(input.env ?? process.env)
  if (!config) throw new Error('Platform SMTP is not configured (PLATFORM_SMTP_*)')

  const result = await transportFor(config).sendMail({
    from: `"${config.senderName}" <${config.from}>`,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
  })
  return { id: result.messageId ?? null }
}

export async function sendInvitationMail(input: {
  to: string
  inviteUrl: string
  organizationName: string
  inviterEmail: string
  env?: Record<string, string | undefined>
}): Promise<SentMail> {
  const subject = `You are invited to ${input.organizationName}`
  const text = [
    `${input.inviterEmail} invited you to join ${input.organizationName}.`,
    '',
    `Accept the invitation: ${input.inviteUrl}`,
    '',
    'The link works once and expires.',
  ].join('\n')
  return sendPanelMail({
    to: input.to,
    subject,
    text,
    html: wrap(`
      <p><strong>${escapeHtml(input.inviterEmail)}</strong> invited you to join
      <strong>${escapeHtml(input.organizationName)}</strong>.</p>
      <p><a href="${escapeHtml(input.inviteUrl)}">Accept the invitation</a></p>
      <p class="muted">The link works once and expires.</p>
    `),
    env: input.env,
  })
}

export async function sendPasswordResetMail(input: {
  to: string
  resetUrl: string
  env?: Record<string, string | undefined>
}): Promise<SentMail> {
  const subject = 'Reset your password'
  const text = [
    'Someone asked to reset the password for this address.',
    '',
    `Reset it here: ${input.resetUrl}`,
    '',
    'The link expires in one hour. If this was not you, ignore this message.',
  ].join('\n')
  return sendPanelMail({
    to: input.to,
    subject,
    text,
    html: wrap(`
      <p>Someone asked to reset the password for this address.</p>
      <p><a href="${escapeHtml(input.resetUrl)}">Reset your password</a></p>
      <p class="muted">The link expires in one hour. If this was not you, ignore this message.</p>
    `),
    env: input.env,
  })
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

function wrap(body: string): string {
  return `<div style="max-width:560px;margin:0 auto;padding:24px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;line-height:1.5;color:#1f2937">
  ${body}
  <p class="muted" style="color:#6b7280;font-size:13px">Supabase Multitenant</p>
</div>`
}
