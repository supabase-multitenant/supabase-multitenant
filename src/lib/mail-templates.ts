import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { prisma } from '@/lib/db'
import { MAIL_KINDS, MAIL_SERVICE, type MailKind, ensureMailTemplateEnv, isMailKind, mailKeys, templateError } from '@/lib/mail-template-kinds'
import { getProjectsBasePath } from '@/lib/paths'
import { withProjectLock } from '@/lib/project-lock'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'

/**
 * Own subjects and bodies for the auth service's mails. It takes the subject from its environment and
 * fetches the body over HTTP, from a small file server in the project's own stack. If that fetch or
 * the template syntax fails, the service sends its default mail instead.
 */
export class MailTemplateError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
  }
}

const key = (projectId: string, kind: MailKind) => `mail:${projectId}:${kind}`

async function stored(projectId: string, kind: MailKind): Promise<string | null> {
  const row = await prisma.panelSettings.findUnique({ where: { key: key(projectId, kind) } })
  return row ? (JSON.parse(row.value) as { body: string }).body : null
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
        body: (await stored(projectId, id)) ?? '',
      }))
    ),
  }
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
  const before = await stored(projectId, kind)
  const names = mailKeys(kind)
  // The service keeps a fetched body for ten minutes. A new text goes to a new file name, which
  // changes the setting and so recreates the service with nothing cached.
  const file = `${kind}-${createHash('sha256').update(body).digest('hex').slice(0, 12)}.html`
  // The file first: the restarted service may fetch it at once.
  if (body) {
    const folder = path.join(getProjectsBasePath(), project.slug, 'docker', 'volumes', MAIL_SERVICE)
    await fs.mkdir(folder, { recursive: true })
    await fs.writeFile(path.join(folder, file), body)
    const value = JSON.stringify({ body })
    await prisma.panelSettings.upsert({ where: { key: key(projectId, kind) }, update: { value }, create: { key: key(projectId, kind), value } })
  }
  try {
    await applySettings(
      projectId,
      project.slug,
      {
        [names.subject]: subject || null,
        [names.template]: body ? `http://${project.slug}-${MAIL_SERVICE}:8080/${file}` : null,
      },
      body ? [MAIL_SERVICE, 'auth'] : ['auth'],
      (compose) => ensureMailTemplateEnv(compose, project.slug)
    )
  } catch (error) {
    if (before !== null) await prisma.panelSettings.update({ where: { key: key(projectId, kind) }, data: { value: JSON.stringify({ body: before }) } })
    else await prisma.panelSettings.deleteMany({ where: { key: key(projectId, kind) } })
    if (error instanceof SettingsRolledBack) throw new MailTemplateError(error.message, 422)
    throw error
  }
  if (!body) await prisma.panelSettings.deleteMany({ where: { key: key(projectId, kind) } })
}

export function setMailTemplate(projectId: string, kind: string, input: { subject?: unknown; body?: unknown }) {
  return withProjectLock(projectId, () => setLocked(projectId, kind, input))
}
