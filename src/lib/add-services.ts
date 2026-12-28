import { promises as fs } from 'node:fs'
import path from 'node:path'

import { ensureFunctionsEnvFile, ensureStudioAiEnv, namespaceContainerNames } from './compose'
import { getCoreBasePath } from './paths'
import { withResourceLimits } from './resource-limits'
import { PER_PROJECT_OPTIONAL, parseCompose, slimProjectCompose, type OptionalService } from './slim-compose'
import { RETAINED_SHARED_SERVICES } from './tenant-provisioning'

/**
 * Give an existing project an optional service it was created without (#148).
 *
 * A project's compose is slimmed at creation, so a service that was not asked for then is not in
 * the file at all, and `docker compose up <service>` has nothing to start. This builds the missing
 * service blocks the same way creation does (same template, same namespacing, same rewiring to the
 * tenant's gateway listener) and splices *only those blocks* into the project's current compose.
 *
 * Everything already in the file is left byte-for-byte alone: a project never gets its other
 * services silently re-templated (or re-imaged) because someone switched storage on.
 */

/** Transform the core template exactly as `createProject` does, keeping `optional`. */
export function projectComposeFromTemplate(
  template: string,
  options: { slug: string; gatewayPort: number; optional: OptionalService[] }
): string {
  let compose = namespaceContainerNames(template, options.slug)
  compose = ensureFunctionsEnvFile(compose)
  compose = ensureStudioAiEnv(compose)
  compose = compose.replace(/^name: supabase$/m, `name: ${options.slug}`)
  return slimProjectCompose(compose, {
    slug: options.slug,
    gatewayPort: options.gatewayPort,
    keepExtra: [...RETAINED_SHARED_SERVICES],
    optional: options.optional,
  }).compose
}

export interface SpliceResult {
  compose: string
  /** Services that were missing and are now in the compose. */
  added: OptionalService[]
}

/**
 * Splice the blocks for `wanted` optional services that `current` lacks, taken from `generated`.
 * Pure. Services already present are untouched; asking twice adds nothing the second time.
 */
export function spliceOptionalServices(
  current: string,
  generated: string,
  wanted: OptionalService[]
): SpliceResult {
  const cur = parseCompose(current)
  const gen = parseCompose(generated)
  const present = new Set(cur.services.map((s) => s.name))
  const missing = wanted.filter((s) => !present.has(s))
  if (missing.length === 0) return { compose: current, added: [] }

  const blocks: string[] = []
  for (const name of missing) {
    const block = gen.services.find((s) => s.name === name)
    if (!block) throw new Error(`The core template has no "${name}" service to add`)
    const indent = ' '.repeat(cur.serviceIndent)
    // Re-indent if the template used a different service indentation than this file.
    const shift = cur.serviceIndent - gen.serviceIndent
    const lines = block.lines.map((l) =>
      shift > 0 ? ' '.repeat(shift) + l : shift < 0 ? l.replace(new RegExp(`^ {0,${-shift}}`), '') : l
    )
    blocks.push([`${indent}${name}:`, ...lines].join('\n').replace(/\n+$/, ''))
  }

  const existingBody = cur.services
    .map((s) => [`${' '.repeat(cur.serviceIndent)}${s.name}:`, ...s.lines].join('\n').replace(/\n+$/, ''))
    .join('\n\n')
  const body = [existingBody, ...blocks].join('\n\n')
  const compose = [...cur.before, body, ...cur.after].join('\n')

  // Never emit a file that lost something that was there.
  const out = parseCompose(compose)
  const outNames = new Set(out.services.map((s) => s.name))
  for (const s of present) {
    if (!outNames.has(s)) throw new Error(`Refusing to write a compose that lost service ${s}`)
  }
  return { compose, added: missing }
}

/** Optional services named by the requested groups (`storage`, `realtime`, `functions`). */
export function optionalServicesForGroups(groups: string[]): OptionalService[] {
  return PER_PROJECT_OPTIONAL.filter((s) => groups.includes(s))
}

/**
 * Make sure the project's compose contains every optional service its groups ask for.
 * Writes the file only when something was added; returns what was added.
 */
export async function ensureOptionalServicesInCompose(options: {
  projectDir: string
  slug: string
  gatewayPort: number
  groups: string[]
}): Promise<OptionalService[]> {
  const wanted = optionalServicesForGroups(options.groups)
  if (wanted.length === 0) return []

  const composeFile = path.join(options.projectDir, 'docker-compose.yml')
  const current = await fs.readFile(composeFile, 'utf8')
  const present = new Set(parseCompose(current).services.map((s) => s.name))
  if (wanted.every((s) => present.has(s))) return []

  const template = await fs.readFile(path.join(getCoreBasePath(), 'docker', 'docker-compose.yml'), 'utf8')
  const generated = projectComposeFromTemplate(template, {
    slug: options.slug,
    gatewayPort: options.gatewayPort,
    optional: wanted,
  })
  const { compose, added } = spliceOptionalServices(current, generated, wanted)
  if (added.length > 0) {
    await fs.writeFile(`${composeFile}.bak-${Date.now()}`, current)
    // Only the new ones: a changed block would recreate a running container, the database included.
    await fs.writeFile(composeFile, withResourceLimits(compose, added))
  }
  return added
}
