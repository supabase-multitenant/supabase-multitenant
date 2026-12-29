/**
 * pg_cron and pg_net each serve one database, and both default to `postgres`, while applications here
 * live in `supabase_multitenant`: `create extension pg_cron` failed, and pg_net's requests (database
 * webhooks, scheduled function calls) were queued and never sent. Both are given on the database's
 * command line. Changing it recreates the database container.
 */
const SETTINGS = ['cron.database_name=supabase_multitenant', 'pg_net.database_name=supabase_multitenant']
const AFTER = /^([ \t]*)"config_file=\/etc\/postgresql\/postgresql\.conf",?[ \t]*$/m

export const hasCronDatabase = (compose: string) => SETTINGS.every((setting) => compose.includes(setting))

export function withCronDatabase(compose: string): string {
  const missing = SETTINGS.filter((setting) => !compose.includes(setting))
  if (missing.length === 0) return compose
  if (!AFTER.test(compose)) throw new Error('The compose file starts its database in a way this panel does not know')
  return compose.replace(AFTER, (_line, indent) =>
    [`"config_file=/etc/postgresql/postgresql.conf",`, ...missing.flatMap((setting) => ['"-c",', `"${setting}",`])]
      .map((part) => indent + part)
      .join('\n')
  )
}
