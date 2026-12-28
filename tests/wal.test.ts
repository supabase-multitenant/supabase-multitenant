import { describe, expect, it } from 'vitest'

import { WAL_SLOT, receiverArgs } from '@/lib/wal'

describe('the log receiver', () => {
  const args = receiverArgs('alpha', 'db-image', '/data/wal/alpha')

  it('rides in the database’s network, so the database needs no restart or open port', () => {
    expect(args[args.indexOf('--network') + 1]).toBe('container:alpha-db')
    expect(args).not.toContain('-p=5432')
    expect(args[args.indexOf('-h') + 1]).toBe('127.0.0.1')
  })

  it('is bounded and uses a slot, so a pause loses no log', () => {
    expect(args[args.indexOf('--slot') + 1]).toBe(WAL_SLOT)
    expect(args).toContain('--memory')
  })
})
