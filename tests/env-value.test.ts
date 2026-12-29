import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { envValue, mergeEnvFile } from '../src/lib/env-file'

describe('values compose would alter', () => {
  it('are written literally', () => {
    expect(envValue('abc$def-ghi')).toBe("'abc$def-ghi'")
    expect(envValue('a #b')).toBe("'a #b'")
    expect(envValue("it's $HOME")).toBe("'it\\'s $HOME'")
  })

  it('leaves every other value, and quoted ones, as they are', () => {
    for (const plain of ['https://a.com/**', 'plain#hash', 'two words', '"a $b"', '']) expect(envValue(plain)).toBe(plain)
  })

  it('applies to new and replaced lines', async () => {
    const file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'env-')), '.env')
    await fs.writeFile(file, 'A=old\n')
    await mergeEnvFile(file, { A: 'x$y', B: 'p$q' })
    expect(await fs.readFile(file, 'utf8')).toContain("A='x$y'")
    expect(await fs.readFile(file, 'utf8')).toContain("B='p$q'")
  })
})
