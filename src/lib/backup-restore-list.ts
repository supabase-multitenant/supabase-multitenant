/**
 * Which entries of a database dump a restore should replay.
 *
 * A dump holds the project's `public` schema plus the platform schemas needed to carry real data
 * across a restore: `auth` (the people who signed up) and `storage` (their uploaded files' bucket
 * and object rows). Replaying either schema's DDL is unsafe — a fresh project already created that
 * schema with its own ownership, and `--clean` on it clashes (#160: wrong ownership on auth made
 * GoTrue answer 500; the same shape of failure applies to storage). So the restore replays
 * everything in `public`, plus only the DATA of a fixed list of tables per platform schema.
 *
 * `public` itself has the same trap one level up, found by the trial-move dry run: `pg_dump`
 * captures the SCHEMA object for `public` too (its own `CREATE SCHEMA`/owner/ACL entry, separate
 * from the tables inside it), and `--clean` drops and recreates it — discarding the target's own
 * already-correct schema-level grants (USAGE for anon/authenticated/service_role) that its own
 * init set up, with no ACL in the dump to restore them (`--no-acl`). The result isn't a crash, it's
 * silent: every table in `public` restores with its rows intact and PostgREST answers 401/403
 * "permission denied for schema public" for all of them. So `public`'s own SCHEMA/COMMENT-ON-SCHEMA
 * entries are dropped the same way auth/storage's are; every *table* entry in `public` still
 * replays normally — only the schema object itself is left as the target's own.
 *
 * `pg_restore -l` prints one entry per line (`12; 2615 16458 SCHEMA - auth owner`); feeding a
 * filtered copy back with `-L` replays only those entries. A dump with no entries for a schema
 * (an older backup, or a project with that service never enabled) passes through unchanged.
 */

/** Schema name -> the tables whose DATA (never DDL) survives a restore, in the order to load them. */
export const PLATFORM_DATA_TABLES: Record<string, string[]> = {
  // identities.user_id references users.id; load users first (no FK is replayed to order this).
  auth: ['users', 'identities'],
  // objects.bucket_id references buckets.id; load buckets first.
  storage: ['buckets', 'objects'],
}

/** Schemas whose own SCHEMA object (CREATE/OWNER/ACL) is never replayed — the target's own stands. */
const NEVER_REPLAY_SCHEMA_OBJECT = new Set(['public', ...Object.keys(PLATFORM_DATA_TABLES)])

// `<id>; <catalog oid> <object oid> <TYPE WORDS> <schema|-> <rest>`
const ENTRY = /^\d+; \d+ \d+ ([A-Z][A-Z ]*[A-Z]) (\S+) ?(.*)$/

function platformSchema(name: string): string[] | undefined {
  return PLATFORM_DATA_TABLES[name]
}

export function keepRestoreEntry(line: string): boolean {
  if (line.startsWith(';') || line.trim() === '') return true
  const match = ENTRY.exec(line)
  if (!match) return true
  const [, type, schema, rest] = match
  const dataTables = platformSchema(schema)
  if (dataTables) {
    return type === 'TABLE DATA' && dataTables.includes(rest.split(' ')[0])
  }
  if (schema === '-' && [...NEVER_REPLAY_SCHEMA_OBJECT].some((s) => new RegExp(`^(SCHEMA )?${s}(\\s|$)`).test(rest))) {
    return false
  }
  return true
}

function isDataEntry(line: string, schema: string, table: string): boolean {
  const m = ENTRY.exec(line)
  return !!m && m[1] === 'TABLE DATA' && m[2] === schema && m[3].split(' ')[0] === table
}

export function filterRestoreList(listing: string): string {
  const kept = listing.split('\n').filter(keepRestoreEntry)
  // Foreign keys inside a platform schema are not replayed, so pg_restore has no dependency to
  // order its data entries by; put each schema's tables back in PLATFORM_DATA_TABLES order.
  for (const [schema, tables] of Object.entries(PLATFORM_DATA_TABLES)) {
    for (let i = 1; i < tables.length; i++) {
      const laterIdx = kept.findIndex((l) => isDataEntry(l, schema, tables[i]))
      const earlierIdx = kept.findIndex((l) => isDataEntry(l, schema, tables[i - 1]))
      if (laterIdx >= 0 && earlierIdx >= 0 && laterIdx < earlierIdx) {
        const [line] = kept.splice(earlierIdx, 1)
        kept.splice(laterIdx, 0, line)
      }
    }
  }
  return kept.join('\n').replace(/\n*$/, '') + '\n'
}

/** Does this listing carry rows for `schema.table`? Used to tell the caller what a restore brings back. */
export function listingHasData(listing: string, schema: string, table: string): boolean {
  return listing.split('\n').some((l) => isDataEntry(l, schema, table))
}

/** Does this listing carry the end users? */
export function listingHasEndUsers(listing: string): boolean {
  return listingHasData(listing, 'auth', 'users')
}

/** Does this listing carry any uploaded-file metadata? */
export function listingHasStorageObjects(listing: string): boolean {
  return listingHasData(listing, 'storage', 'objects')
}
