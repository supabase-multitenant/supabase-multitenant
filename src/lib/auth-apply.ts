import fs from 'node:fs/promises'
import path from 'node:path'

import { ensureAuthProviderEnv } from '@/lib/auth-providers'
import { prisma } from '@/lib/db'
import { mergeEnvFile } from '@/lib/env-file'
import { getProjectsBasePath } from '@/lib/paths'
import { recreateServices } from '@/lib/service-groups'

/** The new settings did not start; the old ones are back. */
export class AuthSettingsError extends Error {}

const RESTART = ['--wait', '--wait-timeout', '90']

/**
 * Change settings of a project's auth service: write them, recreate only that container, and wait
 * for it to be healthy. If it does not come up, the old files are put back and it is recreated
 * again, so a wrong value cannot leave a project without sign-in. The panel's record is written
 * only after the service accepted the values.
 *
 * A `null` value removes the setting.
 */
export async function applyAuthSettings(
  projectId: string,
  slug: string,
  entries: Record<string, string | null>
): Promise<string[]> {
  const dockerDir = path.join(getProjectsBasePath(), slug, 'docker')
  const envPath = path.join(dockerDir, '.env')
  const composePath = path.join(dockerDir, 'docker-compose.yml')
  const [envBefore, composeBefore] = await Promise.all([
    fs.readFile(envPath, 'utf8'),
    fs.readFile(composePath, 'utf8'),
  ])

  let recreated: string[]
  try {
    await mergeEnvFile(envPath, entries)
    const compose = ensureAuthProviderEnv(composeBefore)
    if (compose !== composeBefore) await fs.writeFile(composePath, compose)
    recreated = await recreateServices(dockerDir, ['auth'], 150000, RESTART)
  } catch (error) {
    await fs.writeFile(envPath, envBefore)
    await fs.writeFile(composePath, composeBefore)
    await recreateServices(dockerDir, ['auth'], 150000, RESTART).catch((restoreError) => {
      console.error(`Auth of ${slug} did not come back with its previous settings either:`, restoreError)
    })
    console.error(`Auth settings of ${slug} were put back:`, error)
    throw new AuthSettingsError(
      'The sign-in service did not start with these settings. The previous settings are back in place.'
    )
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
