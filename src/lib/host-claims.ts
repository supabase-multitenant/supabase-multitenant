import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { prisma } from '@/lib/db'
import { getTraefikDynamicPath } from '@/lib/paths'

/** Does a router definition (file or container label) name this host? */
export const namesHost = (text: string, host: string): boolean =>
  [...text.matchAll(/Host(?:SNI)?\(([^)]*)\)/g)].some((rule) =>
    rule[1].split(',').some((part) => part.replace(/[`"'\\\s]/g, '').toLowerCase() === host)
  )

/**
 * Is this hostname already somebody's? The router in front is shared with the panel, the other
 * projects and whatever else runs on the host, so a project may only add a name nothing else claims.
 */
export async function hostInUse(host: string, own: { id: string; slug: string }): Promise<boolean> {
  const panel = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL
  if (panel && new URL(panel).hostname === host) return true

  const taken = await prisma.project.findFirst({
    where: {
      id: { not: own.id },
      OR: [
        { domain: host },
        { studioDomain: host },
        { envVars: { some: { key: { in: ['GW_API_HOST', 'GW_STUDIO_HOST'] }, value: host } } },
      ],
    },
    select: { id: true },
  })
  if (taken) return true

  const dir = getTraefikDynamicPath()
  for (const entry of await fs.readdir(dir).catch(() => [] as string[])) {
    if (entry === `${own.slug}.yml` || !/\.ya?ml$/i.test(entry)) continue
    if (namesHost(await fs.readFile(path.join(dir, entry), 'utf8').catch(() => ''), host)) return true
  }

  // Apps routed by container labels. If they cannot be read, nothing new is claimed.
  const { stdout } = await promisify(execFile)('docker', ['ps', '-a', '--format', '{{.Labels}}'], {
    timeout: 30_000,
    maxBuffer: 32 * 1024 * 1024,
  })
  return namesHost(stdout, host)
}

/** The first of `name`, `name-2`, `name-3`… that no existing project's address starts with. */
export function freeName(name: string, existingSlugs: string[]): string {
  const taken = new Set(existingSlugs.map((slug) => slug.replace(/-\d+$/, '')))
  // A name ending in a number would lose it to the address rule, so compare what is left.
  const shown = (candidate: string) => `${candidate}-0`.replace(/-\d+$/, '')
  let candidate = name
  for (let n = 2; taken.has(shown(candidate)); n++) candidate = `${name}-${n}`
  return candidate
}
