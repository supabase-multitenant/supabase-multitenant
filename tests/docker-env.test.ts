import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { run } from '../src/lib/shell'

const root = path.join(__dirname, '..', 'src')
const sources = (readdirSync(root, { recursive: true }) as string[])
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file))
  .map((file) => ({ file, code: readFileSync(path.join(root, file), 'utf8') }))

/** The text of a call, from its opening bracket to the matching one. */
function call(code: string, open: number): string {
  let depth = 0
  for (let at = open; at < code.length; at++) {
    if (code[at] === '(') depth++
    else if (code[at] === ')' && --depth === 0) return code.slice(open, at + 1)
  }
  return code.slice(open)
}

const STARTS = /\b(?:exec|execSync|execAsync|execFile|execFileAsync|spawn|spawnSync)\s*(?=\(\s*[`'"]docker\b)/g

describe('every start of compose', () => {
  it('passes the allow-listed environment', () => {
    const bare: string[] = []
    let seen = 0
    for (const { file, code } of sources) {
      for (const match of code.matchAll(STARTS)) {
        const text = call(code, match.index + match[0].length)
        if (!/docker[ -]compose\b|['"]compose['"]/.test(text)) continue
        seen++
        if (!/env:\s*(await composeEnv\(\)|dockerClientEnv\()/.test(text)) bare.push(`${file}: ${text.slice(0, 60)}`)
      }
    }
    expect(seen).toBeGreaterThan(5)
    expect(bare).toEqual([])
  })

  it('is not built anywhere that does not know the allow list', () => {
    // A command assembled elsewhere and started later would slip past the check above.
    const strangers = sources.filter(
      ({ file, code }) =>
        /[`'"]docker compose \$\{|\[\s*['"]compose['"]\s*,/.test(code) && !/compose-env/.test(code) && file !== path.join('lib', 'compose-env.ts')
    )
    expect(strangers.map(({ file }) => file)).toEqual([])
  })

  it('keeps panel settings from docker started through the shell helper', async () => {
    process.env.SMBT_TEST_SECRET = 'panel'
    // A stand-in named docker, which prints what it was given.
    const { mkdtemp, writeFile, chmod, rm } = await import('node:fs/promises')
    const dir = await mkdtemp(path.join((await import('node:os')).tmpdir(), 'docker-env-'))
    await writeFile(path.join(dir, 'docker'), '#!/bin/sh\necho "[$SMBT_TEST_SECRET]"\n')
    await chmod(path.join(dir, 'docker'), 0o755)
    const before = process.env.PATH
    process.env.PATH = `${dir}:${before}`
    try {
      expect((await run('docker', [])).stdout.trim()).toBe('[]')
    } finally {
      process.env.PATH = before
      delete process.env.SMBT_TEST_SECRET
      await rm(dir, { recursive: true })
    }
  })
})
