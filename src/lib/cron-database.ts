/**
 * pg_cron runs in one database, and the image names `postgres`, while applications here live in
 * `supabase_multitenant`, so `create extension pg_cron` failed. It is a start-up setting, so it is
 * given on the database's command line. Changing it recreates the database container.
 */
const SETTING = 'cron.database_name=supabase_multitenant'
const AFTER = /^([ \t]*)"config_file=\/etc\/postgresql\/postgresql\.conf",?[ \t]*$/m

export const hasCronDatabase = (compose: string) => compose.includes(SETTING)

export function withCronDatabase(compose: string): string {
  if (hasCronDatabase(compose)) return compose
  if (!AFTER.test(compose)) throw new Error('The compose file starts its database in a way this panel does not know')
  return compose.replace(AFTER, (_line, indent) => `${indent}"config_file=/etc/postgresql/postgresql.conf",\n${indent}"-c",\n${indent}"${SETTING}",`)
}
