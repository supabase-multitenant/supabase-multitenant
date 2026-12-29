import { withProjectLock } from '@/lib/project-lock'
import fs from 'node:fs/promises'
import path from 'node:path'

import { prisma } from '@/lib/db'
import { mergeEnvFile } from '@/lib/env-file'
import { getProjectsBasePath } from '@/lib/paths'
import { recreateServices } from '@/lib/service-groups'

const RESTART = ['--wait', '--wait-timeout', '90']

/** The new settings did not start; the old ones are back. */
export class SettingsRolledBack extends Error {}

/**
 * Change settings of a running project: write them, recreate only the named containers, and wait for
 * them to be healthy. If they do not come up, the old files are put back and they are recreated
 * again, so a wrong value cannot leave a project down. The panel's record is written only after the
 * services accepted the values. A `null` value removes the setting.
 */
async function applySettingsLocked(
  projectId: string,
  slug: string,
  entries: Record<string, string | null>,
  services: string[],
  editCompose: (compose: string) => string
): Promise<string[]> {
  const dockerDir = path.join(getProjectsBasePath(), slug, 'docker')
  const envPath = path.join(dockerDir, '.env')
  const composePath = path.join(dockerDir, 'docker-compose.yml')
  const [envBefore, composeBefore] = await Promise.all([fs.readFile(envPath, 'utf8'), fs.readFile(composePath, 'utf8')])
  // Before anything is written: a compose file that cannot take the change is left alone.
  const compose = editCompose(composeBefore)

  let recreated: string[]
  try {
    await mergeEnvFile(envPath, entries)
    if (compose !== composeBefore) await fs.writeFile(composePath, compose)
    recreated = await recreateServices(dockerDir, services, 150000, RESTART)
  } catch (error) {
    await fs.writeFile(envPath, envBefore)
    await fs.writeFile(composePath, composeBefore)
    await recreateServices(dockerDir, services, 150000, RESTART).catch((restoreError) => {
      console.error(`${slug} did not come back with its previous settings either:`, restoreError)
    })
    console.error(`Settings of ${slug} were put back:`, error)
    throw new SettingsRolledBack('The services did not start with these settings. The previous settings are back in place.')
  }

  for (const [key, value] of Object.entries(entries)) {
    if (value === null) {
      await prisma.projectEnvVar.deleteMany({ where: { projectId, key } })
    } else {
      await prisma.projectEnvVar.upsert({
        where: { projectId_key: { projectId, key } },
        update: { value },
        create: { projectId, key, value },
      })
    }
  }
  return recreated
}

export function applySettings(...args: Parameters<typeof applySettingsLocked>): ReturnType<typeof applySettingsLocked> {
  return withProjectLock(args[0], () => applySettingsLocked(...args)) as ReturnType<typeof applySettingsLocked>
}
