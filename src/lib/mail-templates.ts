import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

import { prisma } from '@/lib/db'
import { MAIL_KINDS, type MailKind, ensureMailTemplateEnv, isMailKind, mailKeys, templateError } from '@/lib/mail-template-kinds'
import { withProjectLock } from '@/lib/project-lock'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'

/**
 * Own subjects and bodies for the auth service's mails. It takes the subject from its environment and
 * fetches the body over HTTP, so the panel serves each body at an unguessable address. If that fetch
 * or the template syntax fails, the service sends its default mail instead.
 */
export class MailTemplateError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
  }
}

interface Stored {
  body: string
  token: string
}

const key = (projectId: string, kind: MailKind) => `mail:${projectId}:${kind}`

async function stored(projectId: string, kind: MailKind): Promise<Stored | null> {
  const row = await prisma.panelSettings.findUnique({ where: { key: key(projectId, kind) } })
  return row ? (JSON.parse(row.value) as Stored) : null
}

export async function readMailTemplates(projectId: string) {
  const env = await prisma.projectEnvVar.findMany({ where: { projectId, key: { startsWith: 'GOTRUE_MAILER_SUBJECTS_' } } })
  const subjects = new Map(env.map((row) => [row.key, row.value]))
  return {
    templates: await Promise.all(
      MAIL_KINDS.map(async ({ id, label }) => ({
        kind: id,
        label,
        subject: subjects.get(mailKeys(id).subject) ?? '',
        body: (await stored(projectId, id))?.body ?? '',
      }))
    ),
  }
}

/** What the auth service fetches. Null unless the address carries that template's token. */
export async function servedBody(projectId: string, kind: string, token: string): Promise<string | null> {
  if (!isMailKind(kind)) return null
  const found = await stored(projectId, kind)
  if (!found) return null
  const [a, b] = [Buffer.from(token), Buffer.from(found.token)]
  return a.length === b.length && timingSafeEqual(a, b) ? found.body : null
}

/** Saves one mail's subject and body; empty means the default for that part. */
async function setLocked(projectId: string, kind: string, input: { subject?: unknown; body?: unknown }) {
  if (!isMailKind(kind)) throw new MailTemplateError('Unknown mail', 404)
  const subject = typeof input.subject === 'string' ? input.subject.trim() : ''
  const body = typeof input.body === 'string' ? input.body : ''
  const problem = templateError(subject, body)
  if (problem) throw new MailTemplateError(problem)

  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { slug: true, status: true } })
  if (!project) throw new MailTemplateError('No such project', 404)
  if (project.status === 'paused') throw new MailTemplateError('Resume the project first', 409)
  const panel = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? '').replace(/\/+$/, '')
  if (body && !panel) throw new MailTemplateError('The panel has no public address (AUTH_URL)', 409)

  const before = await stored(projectId, kind)
  const token = before?.token ?? randomBytes(24).toString('base64url')
  const names = mailKeys(kind)
  // The service keeps a fetched body for ten minutes. A new text needs a new address, which changes
  // the setting and so recreates the service with nothing cached.
  const version = createHash('sha256').update(body).digest('hex').slice(0, 12)
  // The body first: the restarted service may fetch it at once.
  if (body) {
    const value = JSON.stringify({ body, token } satisfies Stored)
    await prisma.panelSettings.upsert({ where: { key: key(projectId, kind) }, update: { value }, create: { key: key(projectId, kind), value } })
  }
  try {
    await applySettings(
      projectId,
      project.slug,
      {
        [names.subject]: subject || null,
        [names.template]: body ? `${panel}/api/mail-templates/${projectId}/${kind}?t=${token}&v=${version}` : null,
      },
      ['auth'],
      ensureMailTemplateEnv
    )
  } catch (error) {
    if (before) await prisma.panelSettings.update({ where: { key: key(projectId, kind) }, data: { value: JSON.stringify(before) } })
    else await prisma.panelSettings.deleteMany({ where: { key: key(projectId, kind) } })
    if (error instanceof SettingsRolledBack) throw new MailTemplateError(error.message, 422)
    throw error
  }
  if (!body) await prisma.panelSettings.deleteMany({ where: { key: key(projectId, kind) } })
}

export function setMailTemplate(projectId: string, kind: string, input: { subject?: unknown; body?: unknown }) {
  return withProjectLock(projectId, () => setLocked(projectId, kind, input))
}
