import { describe, expect, it } from 'vitest'

import { withProjectLock } from '../src/lib/project-lock'

const later = () => new Promise((done) => setTimeout(done, 10))

describe('one change to a project at a time', () => {
  it('runs a second change only after the first, so its rollback cannot undo it', async () => {
    let file = 'start'
    const failing = withProjectLock('a', async () => {
      const before = file
      file = 'broken'
      await later()
      file = before
      throw new Error('rolled back')
    })
    const saving = withProjectLock('a', async () => {
      file = `${file}+saved`
    })
    await expect(failing).rejects.toThrow('rolled back')
    await saving
    expect(file).toBe('start+saved')
  })

  it('lets other projects through and does not wait on itself', async () => {
    const order: string[] = []
    const slow = withProjectLock('b', async () => {
      await later()
      await withProjectLock('b', async () => void order.push('inner'))
    })
    await withProjectLock('c', async () => void order.push('other'))
    await slow
    expect(order).toEqual(['other', 'inner'])
  })
})
