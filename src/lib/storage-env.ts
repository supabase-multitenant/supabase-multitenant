import fs from 'node:fs/promises'
import path from 'node:path'

import { mergeEnvFile } from './env-file'
import { getProjectsBasePath } from './paths'

/**
 * The file backend's bucket prefix, and why it must never be empty.
 *
 * `supabase/storage-api` namespaces every object as `${GLOBAL_S3_BUCKET}/${tenantId}/${bucket}/${key}`
 * even when `STORAGE_BACKEND=file` (see `uploadObject` and `deleteObjects` in the image's
 * `dist/storage/backend/file.js`). An empty value therefore produces a key that starts with `/`,
 * and the backend's path check rejects it: "Invalid key: /<slug>/<bucket>/<key> must be a relative
 * path" (#163). Upstream's own self-hosted compose sets `GLOBAL_S3_BUCKET=stub` for the file
 * backend, which is the value used here.
 */
export const GLOBAL_S3_BUCKET_DEFAULT = 'stub'

/** The storage-related variables a new project is born with. */
export function storageEnvVars(slug: string): Record<string, string> {
  return {
    // The storage service's local-file backend builds each object's on-disk path from this.
    STORAGE_TENANT_ID: slug,
    // Without a bucket prefix the file backend builds an absolute path and rejects every upload.
    GLOBAL_S3_BUCKET: GLOBAL_S3_BUCKET_DEFAULT,
  }
}

export type BackfillStorageEnvResult = {
  /** Projects that actually run the storage service. */
  checked: number
  /** Projects whose `.env` gained at least one missing storage key in this run. */
  written: number
  /** Slugs of the projects that run storage; the caller mirrors the keys into the database. */
  projects: string[]
  failed: Array<{ file: string; error: string }>
}

const STORAGE_IMAGE = 'supabase/storage-api'

/**
 * Give every existing project with storage the bucket prefix it was created without.
 *
 * This is the repair half of #163 for projects older than the fix. It only adds
 * `GLOBAL_S3_BUCKET` when the compose actually runs storage and the `.env` has no non-empty value
 * for it, and it rewrites the file through `mergeEnvFile`, which preserves every other line. A
 * project without storage is not touched, and a second run writes nothing.
 *
 * The value takes effect when the project's stack is next recreated; the panel does not restart
 * tenant containers from this pass.
 */
export async function backfillStorageEnv(slugs: string[]): Promise<BackfillStorageEnvResult> {
  const base = getProjectsBasePath()
  const result: BackfillStorageEnvResult = { checked: 0, written: 0, projects: [], failed: [] }

  for (const slug of slugs) {
    const dockerDir = path.join(base, slug, 'docker')
    const composeFile = path.join(dockerDir, 'docker-compose.yml')
    const envFile = path.join(dockerDir, '.env')

    let compose: string
    try {
      compose = await fs.readFile(composeFile, 'utf8')
    } catch {
      continue
    }
    if (!compose.includes(STORAGE_IMAGE)) continue
    result.checked++
    result.projects.push(slug)

    try {
      let existing = ''
      try {
        existing = await fs.readFile(envFile, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }

      // Only fill keys the file is missing or has empty. A configured bucket is never replaced.
      const missing: Record<string, string> = {}
      for (const [key, value] of Object.entries(storageEnvVars(slug))) {
        const current = new RegExp(`^${key}=(.*)$`, 'm').exec(existing)?.[1]?.trim()
        if (!current) missing[key] = value
      }
      if (Object.keys(missing).length === 0) continue

      await mergeEnvFile(envFile, missing)
      result.written++
    } catch (error) {
      result.failed.push({
        file: envFile,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return result
}
