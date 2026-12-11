import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ENV_DATA_PATH, ENV_MODE } from '@/lib/paths'
import { backfillStorageEnv, GLOBAL_S3_BUCKET_DEFAULT, storageEnvVars } from '@/lib/storage-env'

/**
 * #163: the file backend builds `${GLOBAL_S3_BUCKET}/${tenantId}/...`, so an empty bucket prefix
 * makes every object key absolute and the backend rejects it. These tests pin both halves: the
 * env a new project is born with, and the repair for projects created before the fix.
 */
describe('storageEnvVars', () => {
  it('gives a new project a tenant id and a non-empty bucket prefix', () => {
    const env = storageEnvVars('my-project')
    expect(env.STORAGE_TENANT_ID).toBe('my-project')
    expect(env.GLOBAL_S3_BUCKET).toBe(GLOBAL_S3_BUCKET_DEFAULT)
    expect(env.GLOBAL_S3_BUCKET).not.toBe('')
  })
})

describe('backfillStorageEnv', () => {
  let dataDir: string
  let saved: Record<string, string | undefined>

  async function seed(slug: string, options: { storage: boolean; env?: string }) {
    const docker = path.join(dataDir, 'projects', slug, 'docker')
    await fs.mkdir(docker, { recursive: true })
    const image = options.storage ? 'image: supabase/storage-api:v1.74.0' : 'image: supabase/rest:v12'
    await fs.writeFile(path.join(docker, 'docker-compose.yml'), `services:\n  x:\n    ${image}\n`)
    if (options.env !== undefined) await fs.writeFile(path.join(docker, '.env'), options.env)
    return docker
  }

  const read = (docker: string) => fs.readFile(path.join(docker, '.env'), 'utf8')

  beforeEach(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-env-'))
    saved = { [ENV_MODE]: process.env[ENV_MODE], [ENV_DATA_PATH]: process.env[ENV_DATA_PATH] }
    process.env[ENV_MODE] = 'production'
    process.env[ENV_DATA_PATH] = dataDir
  })

  afterEach(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await fs.rm(dataDir, { recursive: true, force: true })
  })

  it('adds the bucket prefix to a project with storage, keeping every other line', async () => {
    const docker = await seed('with-storage', {
      storage: true,
      env: 'STORAGE_TENANT_ID=with-storage\nPOSTGRES_PASSWORD=keep-me\n',
    })

    const result = await backfillStorageEnv(['with-storage'])

    expect(result).toEqual({ checked: 1, written: 1, projects: ['with-storage'], failed: [] })
    const env = await read(docker)
    expect(env).toContain(`GLOBAL_S3_BUCKET=${GLOBAL_S3_BUCKET_DEFAULT}`)
    expect(env).toContain('POSTGRES_PASSWORD=keep-me')
    expect(env).toContain('STORAGE_TENANT_ID=with-storage')
  })

  it('replaces an empty value and is a no-op on the second run', async () => {
    const docker = await seed('empty-value', { storage: true, env: 'GLOBAL_S3_BUCKET=\nSTORAGE_TENANT_ID=empty-value\n' })

    const first = await backfillStorageEnv(['empty-value'])
    const second = await backfillStorageEnv(['empty-value'])

    expect(first.written).toBe(1)
    expect(second.written).toBe(0)
    const env = await read(docker)
    expect(env).toContain(`GLOBAL_S3_BUCKET=${GLOBAL_S3_BUCKET_DEFAULT}`)
    expect(env).toContain('STORAGE_TENANT_ID=empty-value')
  })

  it('never overwrites a configured bucket and never touches a project without storage', async () => {
    const configured = await seed('configured', { storage: true, env: 'GLOBAL_S3_BUCKET=real-bucket\nSTORAGE_TENANT_ID=configured\n' })
    const restOnly = await seed('rest-only', { storage: false, env: 'GLOBAL_S3_BUCKET=\n' })

    const result = await backfillStorageEnv(['configured', 'rest-only'])

    expect(result.checked).toBe(1)
    expect(result.written).toBe(0)
    expect(result.projects).toEqual(['configured'])
    expect(await read(configured)).toBe('GLOBAL_S3_BUCKET=real-bucket\nSTORAGE_TENANT_ID=configured\n')
    expect(await read(restOnly)).toBe('GLOBAL_S3_BUCKET=\n')
  })
})
