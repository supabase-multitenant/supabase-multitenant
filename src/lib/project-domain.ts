import { parentDomainOf } from '@/lib/parent-domain'

/**
 * The domain a project's hosts hang off: the one it was created with, read from its stored host.
 * The panel may move to another name, or new projects to another domain, and existing projects keep
 * the addresses their applications use.
 */
export function projectDomainOf(env: Record<string, string>, fallback: string): string {
  return (env.GW_API_HOST && parentDomainOf(env.GW_API_HOST)?.slice(1)) || fallback
}

/**
 * The settings that change when a project's public address does (its own domain set or removed):
 * what auth, storage, functions and Studio hand out, and the callback of each sign-in provider.
 */
export function publicUrlEntries(env: Record<string, string>, url: string): Record<string, string> {
  const before = env.API_EXTERNAL_URL ?? ''
  if (before === url) return {}
  const entries: Record<string, string> = { API_EXTERNAL_URL: url, SUPABASE_PUBLIC_URL: url }
  for (const [key, value] of Object.entries(env)) {
    if (before && /^GOTRUE_EXTERNAL_[A-Z0-9_]+_REDIRECT_URI$/.test(key) && value.startsWith(`${before}/`)) {
      entries[key] = url + value.slice(before.length)
    }
  }
  return entries
}
