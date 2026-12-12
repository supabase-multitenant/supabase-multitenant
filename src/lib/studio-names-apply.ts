import path from 'node:path'

import { prisma } from './db'
import { getProjectsBasePath } from './paths'
import { updateProjectEnvVars } from './project'
import { recreateServices } from './service-groups'
import { studioNameBackfill } from './studio-names'

export interface StudioNameResult {
  renamed: string[]
  failed: Array<{ slug: string; error: string }>
}

/**
 * Give existing projects' Studios their real names (they were all born "Default Project").
 *
 * Only generic defaults are replaced. A running project's Studio is recreated so the name shows at
 * once; a paused one picks it up on its next deploy. One project failing does not stop the rest.
 */
export async function backfillStudioNames(slugs: string[]): Promise<StudioNameResult> {
  const result: StudioNameResult = { renamed: [], failed: [] }
  const projects = await prisma.project.findMany({
    where: { slug: { in: slugs } },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      organization: { select: { name: true } },
      envVars: {
        where: { key: { in: ['STUDIO_DEFAULT_PROJECT', 'STUDIO_DEFAULT_ORGANIZATION'] } },
        select: { key: true, value: true },
      },
    },
  })
  for (const project of projects) {
    const changes = studioNameBackfill(
      Object.fromEntries(project.envVars.map((v) => [v.key, v.value])),
      project.name,
      project.organization?.name
    )
    if (Object.keys(changes).length === 0) continue
    try {
      const written = await updateProjectEnvVars(project.id, changes)
      if (!written.success) throw new Error('Could not write the env file')
      if (project.status === 'active') {
        await recreateServices(path.join(getProjectsBasePath(), project.slug, 'docker'), ['studio'])
      }
      result.renamed.push(project.slug)
    } catch (error) {
      result.failed.push({ slug: project.slug, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return result
}
