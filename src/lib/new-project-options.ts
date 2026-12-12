/**
 * What the New Project dialog lets an owner choose, and how each choice reaches the database.
 *
 * The defaults are what a project gets without asking: Data API on, new tables granted to the API
 * roles, no automatic RLS. A project that keeps all defaults needs no extra SQL.
 */

export interface SecurityOptions {
  dataApi?: boolean
  exposeNewTables?: boolean
  autoRls?: boolean
}

/** Set while the chosen settings still have to be applied to the database (first deploy). */
export const SECURITY_PENDING_KEY = 'SBMT_SECURITY_PENDING'
const DATA_API_KEY = 'SBMT_DATA_API'
const EXPOSE_KEY = 'SBMT_EXPOSE_NEW_TABLES'
const AUTO_RLS_KEY = 'SBMT_AUTO_RLS'

export const DEFAULT_API_SCHEMAS = 'public,storage,graphql_public'
/** PostgREST needs at least one schema; an empty one of its own exposes nothing. */
export const DISABLED_API_SCHEMA = 'data_api_disabled'

/**
 * The database password is interpolated into connection URLs and into compose files, so only
 * characters that mean nothing to either are accepted.
 */
const PASSWORD_RE = /^[A-Za-z0-9._~-]+$/

export function databasePasswordError(password: string): string | null {
  if (password.length < 12) return 'The database password needs at least 12 characters.'
  if (password.length > 128) return 'The database password can be at most 128 characters.'
  if (!PASSWORD_RE.test(password)) {
    return 'The database password may contain only letters, digits and . _ ~ -'
  }
  return null
}

export function securityEnv(options: SecurityOptions = {}): Record<string, string> {
  const dataApi = options.dataApi !== false
  const expose = options.exposeNewTables !== false
  const autoRls = options.autoRls === true
  return {
    PGRST_DB_SCHEMAS: dataApi ? DEFAULT_API_SCHEMAS : DISABLED_API_SCHEMA,
    [DATA_API_KEY]: String(dataApi),
    [EXPOSE_KEY]: String(expose),
    [AUTO_RLS_KEY]: String(autoRls),
    [SECURITY_PENDING_KEY]: String(!dataApi || !expose || autoRls),
  }
}

const REVOKE_DEFAULTS = ['postgres', 'supabase_admin']
  .flatMap((role) =>
    ['tables', 'sequences', 'functions'].map(
      (kind) =>
        `alter default privileges for role ${role} in schema public revoke all on ${kind} from anon, authenticated, service_role;`
    )
  )
  .join('\n')

const AUTO_RLS_SQL = `create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name = 'public' then
      execute format('alter table if exists %s enable row level security', cmd.object_identity);
    end if;
  end loop;
end;
$$;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated, service_role;
drop event trigger if exists ensure_rls;
create event trigger ensure_rls on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();`

/** The SQL still owed to this project's database, or '' when there is none. */
export function pendingSecuritySql(env: Record<string, string | undefined>): string {
  if (env[SECURITY_PENDING_KEY] !== 'true') return ''
  const parts: string[] = []
  if (env[DATA_API_KEY] === 'false') parts.push(`create schema if not exists ${DISABLED_API_SCHEMA};`)
  if (env[EXPOSE_KEY] === 'false') parts.push(REVOKE_DEFAULTS)
  // Last, so a failure earlier in the script leaves no half-configured trigger behind.
  if (env[AUTO_RLS_KEY] === 'true') parts.push(AUTO_RLS_SQL)
  return parts.join('\n')
}
