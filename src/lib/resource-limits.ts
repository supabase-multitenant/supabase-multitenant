import { parseCompose } from './slim-compose'

/**
 * Memory and CPU caps per service of a project, so that one project cannot take the host from the
 * others. Measured 2026-12-28: a new project idles at about 420 MB (830 MB with every service); under
 * load no service but the database came near its cap. A database that needs more than its cap has
 * processes killed and refuses connections for some seconds while it recovers.
 */
export const SERVICE_LIMITS: Record<string, { memory: string; cpus: number }> = {
  db: { memory: '2g', cpus: 2 },
  auth: { memory: '256m', cpus: 1 },
  rest: { memory: '256m', cpus: 1 },
  meta: { memory: '384m', cpus: 1 },
  studio: { memory: '512m', cpus: 1 },
  storage: { memory: '512m', cpus: 1 },
  imgproxy: { memory: '512m', cpus: 1 },
  realtime: { memory: '512m', cpus: 1 },
  functions: { memory: '512m', cpus: 1 },
}

/**
 * Add the caps to the named services (all known ones by default). A service that already has a
 * `mem_limit` is left alone. Changing a service's block makes the next start recreate its
 * container, so never pass a service of a running project unless that is intended.
 */
export function withResourceLimits(compose: string, only?: string[]): string {
  const parts = parseCompose(compose)
  const pad = ' '.repeat(parts.serviceIndent + 2)
  const header = ' '.repeat(parts.serviceIndent)
  const blocks = parts.services.flatMap(({ name, lines }) => {
    const limit = SERVICE_LIMITS[name]
    const skip = !limit || (only && !only.includes(name)) || lines.some((l) => /^\s+mem_limit:/.test(l))
    const caps = skip
      ? []
      : [`${pad}mem_limit: ${limit.memory}`, `${pad}memswap_limit: ${limit.memory}`, `${pad}cpus: ${limit.cpus}`]
    return [`${header}${name}:`, ...caps, ...lines]
  })
  return [...parts.before, ...blocks, ...parts.after].join('\n')
}
