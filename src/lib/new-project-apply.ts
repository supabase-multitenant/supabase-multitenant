import { runWithStdin } from './exec-stdin'
import { tenantContainerName } from './gateway'
import { pendingSecuritySql } from './new-project-options'

/**
 * Run the owner's New Project security choices against the new database.
 *
 * Throws when they cannot be applied: an owner who asked for a protection must not be told the
 * deploy succeeded without it.
 */
export async function applySecuritySettings(
  slug: string,
  env: Record<string, string | undefined>,
  { attempts = 20, delayMs = 3000 } = {}
): Promise<boolean> {
  const sql = pendingSecuritySql(env)
  if (!sql) return false

  const db = tenantContainerName(slug, 'db')
  const psql = ['exec', '-i', db, 'psql', '-U', 'supabase_admin', '-d', 'supabase_multitenant', '-v', 'ON_ERROR_STOP=1']

  // A first boot is still running its init scripts when compose returns.
  let lastError = ''
  for (let attempt = 0; attempt < attempts; attempt++) {
    const result = await runWithStdin('docker', [...psql, '--single-transaction', '-f', '-'], sql, { timeoutMs: 60_000 })
    if (result.code === 0) {
      // PostgREST may have started before its schema existed.
      await runWithStdin('docker', ['restart', tenantContainerName(slug, 'rest')], '', { timeoutMs: 60_000 })
      return true
    }
    lastError = result.stderr.trim().slice(0, 200)
    await new Promise((resolve) => setTimeout(resolve, delayMs))
  }
  throw new Error(`The project's security settings could not be applied: ${lastError}. Deploy again to retry.`)
}
