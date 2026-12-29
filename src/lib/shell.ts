/** Running a command without a shell, with its output optionally streamed to an owner-only file. */
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'

import { dockerClientEnv } from './compose-env'

export function run(
  command: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; stdoutFile?: string } = {}
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    // Docker and compose fill `${NAME}` in project files from this: never the panel's own settings.
    const env = options.env ?? (command === 'docker' ? dockerClientEnv(process.env) : process.env)
    const child = spawn(command, args, { env })
    let stdout = ''
    let stderr = ''
    let written: Promise<void> = Promise.resolve()
    if (options.stdoutFile) {
      const file = createWriteStream(options.stdoutFile, { mode: 0o600 })
      written = new Promise((done, fail) => {
        file.on('finish', () => done())
        file.on('error', fail)
      })
      child.stdout.pipe(file)
    } else {
      child.stdout.on('data', (chunk) => (stdout = (stdout + chunk).slice(-20_000)))
    }
    child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-4_000)))
    child.on('error', (error) => resolve({ code: -1, stdout, stderr: error.message }))
    child.on('close', (code) => {
      written.then(
        () => resolve({ code: code ?? -1, stdout, stderr }),
        (error: Error) => resolve({ code: -1, stdout, stderr: error.message })
      )
    })
  })
}

export async function must(
  what: string,
  command: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; stdoutFile?: string } = {}
): Promise<string> {
  const result = await run(command, args, options)
  if (result.code !== 0) throw new Error(`${what} failed: ${result.stderr.slice(-500)}`)
  return result.stdout
}
