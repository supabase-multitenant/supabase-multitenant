import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * One change to a project at a time. Changes read the project's files, write them and restart
 * containers, and a failed one puts its earlier copy back: run side by side, that copy would undo the
 * other's change. Re-entrant, so a locked operation may call another on the same project.
 *
 * Kept in the panel process, of which there is one; on `globalThis` so every route shares it.
 */
const shared = globalThis as unknown as { smbtProjectLocks?: Map<string, Promise<unknown>>; smbtHeld?: AsyncLocalStorage<Set<string>> }
const tails = (shared.smbtProjectLocks ??= new Map())
const held = (shared.smbtHeld ??= new AsyncLocalStorage())

export function withProjectLock<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const mine = held.getStore()
  if (mine?.has(projectId)) return work()
  const run = (tails.get(projectId) ?? Promise.resolve()).then(() => held.run(new Set([...(mine ?? []), projectId]), work))
  const tail = run.catch(() => undefined).then(() => {
    if (tails.get(projectId) === tail) tails.delete(projectId)
  })
  tails.set(projectId, tail)
  return run
}
