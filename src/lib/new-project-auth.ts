import { CALLER_ADDRESS_HEADER, RATE_LIMIT_HEADER, wireAuthSettings } from './auth-settings-fields'

/**
 * What a new project's auth service gets beyond the upstream compose file. Existing projects keep
 * what they have.
 */

/** The version the sign-in settings were proven on. A newer one in the upstream file is left alone. */
export const AUTH_VERSION = '2.200.0'

/**
 * Born with Cloud's limits on. The numbers are the service's own defaults, which are Cloud's
 * (https://supabase.com/docs/guides/auth/rate-limits); it only needs to be told where the caller's
 * address is.
 */
export const NEW_PROJECT_AUTH_ENV = { [RATE_LIMIT_HEADER]: CALLER_ADDRESS_HEADER }

const older = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) < 0

export function newProjectAuth(compose: string): string {
  const raised = compose.replace(/(image:[ \t]*supabase\/gotrue:v)(\d+\.\d+\.\d+)/, (line, start: string, version: string) =>
    older(version, AUTH_VERSION) ? start + AUTH_VERSION : line
  )
  return wireAuthSettings(raised, NEW_PROJECT_AUTH_ENV)
}
