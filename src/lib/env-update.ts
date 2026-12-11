/**
 * What an env-editor save should change.
 *
 * The editor shows what is in `project_env_vars`, but a project's `.env` also holds keys that were
 * written straight to the file by repairs and one-off migrations (the storage bucket prefix, the
 * platform SMTP settings, provider credentials). Replacing the file with only the submitted body
 * deleted those keys, which is how an env edit re-broke storage uploads (#163).
 *
 * The rule: the body wins for the keys it names; a key the database knew before but the body
 * omits is an explicit removal; a key only the file knows is never touched.
 */
export type EnvUpdatePlan = {
  /** Keys to write to the database. */
  upserts: Record<string, string>
  /** Keys the database knew and the body dropped: removed from the database and the file. */
  removals: string[]
  /** Entries for `mergeEnvFile`: the body plus `null` for each removal. */
  fileEntries: Record<string, string | null>
}

export function planEnvUpdate(
  existingDbKeys: string[],
  body: Record<string, string>
): EnvUpdatePlan {
  const removals = existingDbKeys.filter((key) => !Object.prototype.hasOwnProperty.call(body, key))
  const fileEntries: Record<string, string | null> = { ...body }
  for (const key of removals) fileEntries[key] = null
  return { upserts: body, removals, fileEntries }
}

/**
 * The write plan for one save. Partial writers (key rotation, migrations) always merge; only the
 * full-set editor passes `removeMissing`. This is the distinction whose absence deleted fifty-nine
 * variables during a three-key rotation (#153 follow-up).
 */
export function planEnvWrite(
  existingDbKeys: string[],
  body: Record<string, string>,
  removeMissing = false
): EnvUpdatePlan {
  if (!removeMissing) return { upserts: body, removals: [], fileEntries: { ...body } }
  return planEnvUpdate(existingDbKeys, body)
}
