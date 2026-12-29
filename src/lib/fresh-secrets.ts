import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { getProjectsBasePath } from '@/lib/paths'
import { generateJwtSecret, mintProjectKeys } from '@/lib/supabase-jwt'

/** Hex, so it is safe inside a connection URL and a .env line. `VAULT_ENC_KEY` wants exactly 32. */
const secret = (length: number) => randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length)

/** A new set of secrets for a project that has not been deployed, with keys signed by the new JWT secret. */
export function freshProjectSecrets(): Record<string, string> {
  const jwtSecret = generateJwtSecret()
  const { anonKey, serviceRoleKey } = mintProjectKeys(jwtSecret)
  return {
    POSTGRES_PASSWORD: secret(32),
    JWT_SECRET: jwtSecret,
    ANON_KEY: anonKey,
    SERVICE_ROLE_KEY: serviceRoleKey,
    DASHBOARD_PASSWORD: secret(16),
    SECRET_KEY_BASE: secret(64),
    VAULT_ENC_KEY: secret(32),
    POOLER_TENANT_ID: `project-${secret(16)}`,
    LOGFLARE_PUBLIC_ACCESS_TOKEN: secret(64),
    LOGFLARE_PRIVATE_ACCESS_TOKEN: secret(64),
  }
}

/** A database that exists keeps its first password, so replacing the secrets would lock it out. */
export async function hasDatabase(slug: string): Promise<boolean> {
  const data = path.join(getProjectsBasePath(), slug, 'docker', 'volumes', 'db', 'data')
  try {
    return (await fs.readdir(data)).length > 0
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
