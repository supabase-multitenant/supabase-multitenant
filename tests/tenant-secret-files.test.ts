import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ENV_DATA_PATH, ENV_MODE } from '@/lib/paths'
import { tightenTenantSecretFiles } from '@/lib/tenant-secret-files'

/**
 * Issue #113: secret files written before the writer was fixed are still `0644` on the host.
 * The repair must tighten them, leave files that are already right alone, tolerate projects
 * with no files, and be a no-op the second time it runs.
 */
describe('tightenTenantSecretFiles', () => {
  let dataDir: string
  let saved: Record<string, string | undefined>

  const mode = async (file: string) => (await fs.stat(file)).mode & 0o777

  async function seed(slug: string, files: Record<string, number>) {
    const docker = path.join(dataDir, 'projects', slug, 'docker')
    await fs.mkdir(docker, { recursive: true })
    for (const [name, fileMode] of Object.entries(files)) {
      const file = path.join(docker, name)
      await fs.writeFile(file, 'SECRET=1\n')
      await fs.chmod(file, fileMode)
    }
    return docker
  }

  beforeEach(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tenant-secrets-'))
    saved = {
      [ENV_MODE]: process.env[ENV_MODE],
      [ENV_DATA_PATH]: process.env[ENV_DATA_PATH],
    }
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

  it('tightens a world-readable .env and .env.functions', async () => {
    const docker = await seed('proj-a', { '.env': 0o644, '.env.functions': 0o640 })

    const result = await tightenTenantSecretFiles(['proj-a'])

    expect(result.checked).toBe(2)
    expect(result.tightened).toBe(2)
    expect(result.failed).toEqual([])
    expect(await mode(path.join(docker, '.env'))).toBe(0o600)
    expect(await mode(path.join(docker, '.env.functions'))).toBe(0o600)
  })

  it('leaves an already-correct file alone, so a second run changes nothing', async () => {
    const docker = await seed('proj-b', { '.env': 0o600 })

    const first = await tightenTenantSecretFiles(['proj-b'])
    const second = await tightenTenantSecretFiles(['proj-b'])

    expect(first.tightened).toBe(0)
    expect(second.tightened).toBe(0)
    expect(await mode(path.join(docker, '.env'))).toBe(0o600)
  })

  it('never rewrites contents, and skips projects with no secret files', async () => {
    const docker = await seed('proj-c', { '.env': 0o644 })
    await fs.mkdir(path.join(dataDir, 'projects', 'proj-empty', 'docker'), { recursive: true })

    const result = await tightenTenantSecretFiles(['proj-c', 'proj-empty'])

    expect(result.checked).toBe(1)
    expect(result.tightened).toBe(1)
    expect(await fs.readFile(path.join(docker, '.env'), 'utf8')).toBe('SECRET=1\n')
  })
})
