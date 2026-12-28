import { describe, expect, it } from 'vitest'

import { PANEL_SECRET_NAMES, snapshotArgs, vaultPaths } from '@/lib/vault'
import { XATTRS } from '@/lib/backup'

describe('the backup vault', () => {
  const paths = vaultPaths({ BACKUP_VAULT_REPOSITORY: 's3:example/bucket' })

  it('goes wherever the setting says', () => {
    expect(paths.repository).toBe('s3:example/bucket')
    expect(vaultPaths({}).repository.endsWith('backup-vault')).toBe(true)
  })

  it('never includes its own key, nor the live files of a running database', () => {
    const args = snapshotArgs(paths, '/data/projects', ['up'])
    const excluded = args.filter((_, i) => args[i - 1] === '--exclude')
    expect(excluded).toContain(paths.keyFile)
    expect(excluded).toContain('/data/projects/up/docker/volumes/db/data')
    // A stopped project's database is consistent on disk and is kept.
    expect(excluded.join()).not.toContain('/stopped/')
    expect(args).toContain('/data/projects')
  })

  it('keeps what a rebuilt panel needs to read its own data and sessions', () => {
    for (const name of ['DATABASE_URL', 'NEXTAUTH_SECRET', 'SHARED_GATEWAY_BASIC_AUTH']) {
      expect(PANEL_SECRET_NAMES).toContain(name)
    }
  })

  it('archives stored files with their attributes', () => {
    expect(XATTRS).toContain('--xattrs')
  })
})
