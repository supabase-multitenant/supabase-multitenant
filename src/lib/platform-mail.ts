import fs from 'node:fs/promises'
import path from 'node:path'

import { wireAuthSettings } from './auth-settings-fields'
import { prisma } from './db'
import { mergeEnvFile } from './env-file'
import { getProjectsBasePath } from './paths'
import { PLATFORM_MAIL_KEY, pending, platformMailSettings, platformSmtpEnv } from './platform-smtp'
import { applySettings } from './settings-apply'

/** Who platform mail may go to: the organization's owner and members, or the project's owner. */
export async function platformMailAddresses(organizationId: string | null | undefined, ownerId: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: organizationId
      ? { OR: [{ organizations: { some: { id: organizationId } } }, { organizationMembers: { some: { organizationId } } }] }
      : { id: ownerId },
    select: { email: true },
  })
  return [...new Set(users.map((user) => user.email.toLowerCase()))].filter((email) => !/[,\s'"$#]/.test(email)).sort()
}

async function wanted(projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { slug: true, status: true, organizationId: true, ownerId: true, envVars: true },
  })
  if (!project) return null
  const env = Object.fromEntries(project.envVars.map((row) => [row.key, row.value]))
  if (!env[PLATFORM_MAIL_KEY]) return null
  const addresses = await platformMailAddresses(project.organizationId, project.ownerId)
  return { project, changes: pending(env, platformMailSettings(env, addresses, platformSmtpEnv())) }
}

/** Before a deploy starts the services: write what the limit needs into the project's files. */
export async function reconcilePlatformMail(projectId: string): Promise<void> {
  const found = await wanted(projectId)
  if (!found || Object.keys(found.changes).length === 0) return
  const dir = path.join(getProjectsBasePath(), found.project.slug, 'docker')
  const composePath = path.join(dir, 'docker-compose.yml')
  await mergeEnvFile(path.join(dir, '.env'), found.changes)
  await fs.writeFile(composePath, wireAuthSettings(await fs.readFile(composePath, 'utf8'), found.changes))
  for (const [key, value] of Object.entries(found.changes)) {
    if (value === null) await prisma.projectEnvVar.deleteMany({ where: { projectId, key } })
    else await prisma.projectEnvVar.upsert({ where: { projectId_key: { projectId, key } }, update: { value }, create: { projectId, key, value } })
  }
}

/** After members changed: give each running project of the organization the new list. */
export async function refreshPlatformMail(organizationId: string): Promise<void> {
  const projects = await prisma.project.findMany({
    where: { organizationId, envVars: { some: { key: PLATFORM_MAIL_KEY } } },
    select: { id: true },
  })
  for (const { id } of projects) {
    try {
      const found = await wanted(id)
      // A paused or never deployed project takes the list on its next deploy.
      if (!found || found.project.status !== 'active' || Object.keys(found.changes).length === 0) continue
      await applySettings(id, found.project.slug, found.changes, ['auth'], (compose) => wireAuthSettings(compose, found.changes))
    } catch (error) {
      console.error(`Mail recipients of project ${id} were not updated:`, error)
    }
  }
}
