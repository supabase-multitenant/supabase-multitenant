import fs from 'node:fs/promises'
import path from 'node:path'

import { FUNCTIONS_ENV_FILE } from './compose'
import { getProjectsBasePath } from './paths'
import { SECRET_FILE_MODE } from './secret-file'

/**
 * Every file under a project's `docker/` directory that holds credentials.
 *
 * Both are written through `writeSecretFile`, so a file the panel creates today is owner-only.
 * The problem is the files that already exist: `writeFile`'s `mode` only applies at creation, so
 * anything written before the fix (issue #113) is still `0644` — readable by every local user
 * and every container that can mount `/data`.
 */
export const TENANT_SECRET_FILE_NAMES = ['.env', FUNCTIONS_ENV_FILE] as const

export type TightenSecretFilesResult = {
  /** Secret files found on disk. */
  checked: number
  /** Files whose mode actually changed, which is 0 on a second run. */
  tightened: number
  failed: Array<{ file: string; error: string }>
}

/**
 * Bring every existing project's secret files down to `0600`, idempotently.
 *
 * This is the repair half of issue #113: the writer was fixed to set the mode, but nothing goes
 * back over the projects created before that. It only ever *removes* permission bits and never
 * rewrites a file's contents, so running it is safe on a live host and running it twice does
 * nothing the second time.
 *
 * A missing file is not an error — a project that never enabled functions has no
 * `.env.functions`. A file that cannot be `stat`ed or `chmod`ed is reported and the pass moves on,
 * for the same reason the gateway sync does: one broken tenant must not stop the repair for the
 * rest (constitution II).
 */
export async function tightenTenantSecretFiles(
  slugs: string[]
): Promise<TightenSecretFilesResult> {
  const base = getProjectsBasePath()
  const result: TightenSecretFilesResult = { checked: 0, tightened: 0, failed: [] }

  for (const slug of slugs) {
    for (const name of TENANT_SECRET_FILE_NAMES) {
      const file = path.join(base, slug, 'docker', name)
      let mode: number
      try {
        mode = (await fs.stat(file)).mode & 0o777
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        result.failed.push({ file, error: error instanceof Error ? error.message : String(error) })
        continue
      }

      result.checked++
      if (mode === SECRET_FILE_MODE) continue

      try {
        await fs.chmod(file, SECRET_FILE_MODE)
        result.tightened++
      } catch (error) {
        result.failed.push({ file, error: error instanceof Error ? error.message : String(error) })
      }
    }
  }

  return result
}
