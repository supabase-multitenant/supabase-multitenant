import { describe, expect, it } from 'vitest'

import { WAL_SLOT, receiverArgs, databasePort } from '@/lib/wal'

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

describe('reading the database port', () => {
  it('finds it wherever Docker puts it, the first variable included', () => {
    expect(databasePort('true abc image:1 PGPORT=14011\nA=1\n')).toBe('14011')
    expect(databasePort('true abc image:1 A=1\nPGPORT=14176\nB=2\n')).toBe('14176')
    expect(databasePort('true abc image:1 XPGPORT=1\n')).toBe('5432')
  })
})
