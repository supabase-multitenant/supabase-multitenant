import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

import { ENV_DATA_PATH, ENV_MODE } from '../src/lib/paths'
import {
  EdgeFunctionError,
  assertFunctionName,
  deleteFunction,
  deployFunction,
  functionsDir,
  linesForFunction,
  listFunctions,
} from '../src/lib/edge-functions'

describe('edge functions from the panel (#149)', () => {
  beforeEach(() => {
    process.env[ENV_MODE] = 'production'
    process.env[ENV_DATA_PATH] = mkdtempSync(path.join(os.tmpdir(), 'fns-'))
  })

  it('rejects unsafe or reserved names', () => {
    for (const bad of ['../x', 'Main', 'main', '', 'a/b', 'x'.repeat(64), '-lead']) {
      expect(() => assertFunctionName(bad)).toThrow(EdgeFunctionError)
    }
    expect(assertFunctionName('hello-world_2')).toBe('hello-world_2')
  })

  it('deploys, lists, replaces and deletes', async () => {
    expect((await deployFunction('p-1', 'hello', 'Deno.serve(() => new Response("1"))')).replaced).toBe(false)
    expect((await deployFunction('p-1', 'hello', 'Deno.serve(() => new Response("2"))')).replaced).toBe(true)
    expect((await listFunctions('p-1')).map((f) => f.name)).toEqual(['hello'])
    expect(await readFile(path.join(functionsDir('p-1'), 'hello', 'index.ts'), 'utf8')).toContain('"2"')
    await deleteFunction('p-1', 'hello')
    expect(await listFunctions('p-1')).toEqual([])
    await expect(deleteFunction('p-1', 'hello')).rejects.toMatchObject({ status: 404 })
  })

  it('refuses empty source', async () => {
    await expect(deployFunction('p-1', 'x', '  ')).rejects.toThrow(EdgeFunctionError)
  })

  it('picks the log lines that name the function, not its prefixes', () => {
    const log = ['serving the request with hello', 'booted hello-two', 'worker hello: ok', 'other'].join('\n')
    expect(linesForFunction(log, 'hello')).toEqual(['serving the request with hello', 'worker hello: ok'])
  })
})
