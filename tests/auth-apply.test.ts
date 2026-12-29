import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const recreate = vi.fn()
const upsert = vi.fn()
let base = ''

vi.mock('@/lib/service-groups', () => ({ recreateServices: (...args: unknown[]) => recreate(...args) }))
vi.mock('@/lib/paths', () => ({ getProjectsBasePath: () => base }))
vi.mock('@/lib/db', () => ({ prisma: { projectEnvVar: { upsert, deleteMany: vi.fn() } } }))

const ENV = 'SITE_URL=https://old.example.com\n'
const COMPOSE = 'services:\n  auth:\n    environment:\n      A: 1\n'

describe('applyAuthSettings', () => {
  let dir = ''
  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'apply-'))
    dir = path.join(base, 'p', 'docker')
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, '.env'), ENV)
    await fs.writeFile(path.join(dir, 'docker-compose.yml'), COMPOSE)
    recreate.mockReset()
    upsert.mockReset()
  })

  it('puts both files back and records nothing when auth does not come up', async () => {
    const { AuthSettingsError, applyAuthSettings } = await import('../src/lib/auth-apply')
    recreate.mockRejectedValueOnce(new Error('unhealthy')).mockResolvedValueOnce(['auth'])
    await expect(applyAuthSettings('id', 'p', { SITE_URL: 'https://new.example.com' })).rejects.toBeInstanceOf(AuthSettingsError)
    expect(await fs.readFile(path.join(dir, '.env'), 'utf8')).toBe(ENV)
    expect(await fs.readFile(path.join(dir, 'docker-compose.yml'), 'utf8')).toBe(COMPOSE)
    expect(recreate).toHaveBeenCalledTimes(2)
    expect(upsert).not.toHaveBeenCalled()
  })

  it('writes the files and the record when it does', async () => {
    const { applyAuthSettings } = await import('../src/lib/auth-apply')
    recreate.mockResolvedValue(['auth'])
    await applyAuthSettings('id', 'p', { SITE_URL: 'https://new.example.com' })
    expect(await fs.readFile(path.join(dir, '.env'), 'utf8')).toContain('https://new.example.com')
    expect(upsert).toHaveBeenCalledTimes(1)
  })
})
