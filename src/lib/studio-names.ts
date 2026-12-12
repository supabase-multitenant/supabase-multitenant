/**
 * The names a project's Studio shows. Self-hosted Studio has one fixed project (`/project/default`)
 * and takes its display names from the environment, so without these every project reads
 * "Default Project" in "Default Organization".
 */
export const DEFAULT_STUDIO_PROJECT = 'Default Project'
export const DEFAULT_STUDIO_ORGANIZATION = 'Default Organization'

/** A name that is safe as a `.env` value and in compose interpolation. */
export function envSafeName(name: string | null | undefined, fallback: string): string {
  const cleaned = (name ?? '')
    .replace(/[\r\n"'`$\\#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64)
  return cleaned || fallback
}

export function studioNameEnv(projectName: string, organizationName?: string | null) {
  return {
    STUDIO_DEFAULT_PROJECT: envSafeName(projectName, DEFAULT_STUDIO_PROJECT),
    STUDIO_DEFAULT_ORGANIZATION: envSafeName(organizationName, DEFAULT_STUDIO_ORGANIZATION),
  }
}

/**
 * What to change for an existing project: only values still on the generic default, so a name the
 * owner typed into the env editor is never overwritten.
 */
export function studioNameBackfill(
  current: Record<string, string | undefined>,
  projectName: string,
  organizationName?: string | null
): Record<string, string> {
  const wanted = studioNameEnv(projectName, organizationName)
  const out: Record<string, string> = {}
  for (const [key, generic] of [
    ['STUDIO_DEFAULT_PROJECT', DEFAULT_STUDIO_PROJECT],
    ['STUDIO_DEFAULT_ORGANIZATION', DEFAULT_STUDIO_ORGANIZATION],
  ] as const) {
    const have = current[key]
    if ((!have || have === generic) && wanted[key] !== (have ?? '')) out[key] = wanted[key]
  }
  return out
}
