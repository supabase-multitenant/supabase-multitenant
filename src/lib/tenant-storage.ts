import { prisma } from './db'
import { apiUrlFor } from './project-endpoints'

/**
 * Talk to a project's Storage API as the platform (#156).
 *
 * Same path a client uses (the project's public API host, vetted by the gateway), with the
 * project's service_role key kept on the server. The panel never hands that key to the browser.
 */
export class TenantStorageError extends Error {
  constructor(
    message: string,
    readonly status = 502
  ) {
    super(message)
    this.name = 'TenantStorageError'
  }
}

export const BUCKET_NAME = /^[a-z0-9][a-z0-9._-]{1,62}$/

export async function storageTarget(projectId: string): Promise<{ apiUrl: string; key: string }> {
  const rows = await prisma.projectEnvVar.findMany({ where: { projectId } })
  const env = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  const apiUrl = apiUrlFor(env)
  const key = env.SERVICE_ROLE_KEY ?? ''
  if (!apiUrl) throw new TenantStorageError('This project has no public API URL recorded yet', 409)
  if (!key) throw new TenantStorageError('This project has no service_role key recorded', 409)
  return { apiUrl, key }
}

export async function storageFetch(
  target: { apiUrl: string; key: string },
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  try {
    return await fetch(`${target.apiUrl}/storage/v1${path}`, {
      ...init,
      headers: { apikey: target.key, Authorization: `Bearer ${target.key}`, ...(init.headers ?? {}) },
      redirect: 'manual',
    })
  } catch (error) {
    throw new TenantStorageError(
      `Storage is unreachable (is the storage service enabled?): ${error instanceof Error ? error.message : error}`
    )
  }
}

export function publicObjectUrl(apiUrl: string, bucket: string, objectPath: string): string {
  return `${apiUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`
}
