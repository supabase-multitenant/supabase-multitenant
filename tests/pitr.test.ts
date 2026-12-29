import { describe, expect, it } from 'vitest'

import { planRestore, recoveryTime, restorableWindows, type Era } from '../src/lib/pitr'

const eras: Era[] = [
  { from: 100, to: 200, directory: 'old', current: false },
  { from: 200, to: 400, directory: 'now', current: true },
]
const copies = [{ id: 'early', at: 90 }, { id: 'a', at: 120 }, { id: 'b', at: 150 }, { id: 'c', at: 250 }]

describe('point-in-time restore', () => {
  it('offers each era from its first copy to its end', () => {
    expect(restorableWindows(eras, copies).map((w) => [w.first, w.to])).toEqual([[120, 200], [250, 400]])
    expect(restorableWindows(eras, [{ at: 90 }])).toEqual([])
  })

  it('takes the newest copy of the same era before the moment, with that era\'s log', () => {
    expect(planRestore(eras, copies, 140)).toMatchObject({ copies: [{ id: 'a' }], era: { directory: 'old' } })
    expect(planRestore(eras, copies, 199)).toMatchObject({ copies: [{ id: 'b' }, { id: 'a' }] })
    expect(planRestore(eras, copies, 300)).toMatchObject({ copies: [{ id: 'c' }], era: { directory: 'now' } })
  })

  it('refuses a moment no copy and log cover', () => {
    for (const at of [95, 119, 220, 401]) expect(planRestore(eras, copies, at)).toBeNull()
  })
})

describe('the moment as the server reads it at startup', () => {
  it('has a numeric offset, no letters', () => {
    expect(recoveryTime(new Date('2026-12-29T22:30:07.946Z'))).toBe('2026-12-29 22:30:07.946+00')
  })
})
