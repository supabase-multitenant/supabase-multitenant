import { ensureAuthProviderEnv } from '@/lib/auth-providers'
import { SettingsRolledBack, applySettings } from '@/lib/settings-apply'

/** The new settings did not start; the old ones are back. */
export class AuthSettingsError extends Error {}

/** Settings of the auth service alone, all or nothing. */
export async function applyAuthSettings(
  projectId: string,
  slug: string,
  entries: Record<string, string | null>
): Promise<string[]> {
  try {
    return await applySettings(projectId, slug, entries, ['auth'], ensureAuthProviderEnv)
  } catch (error) {
    if (!(error instanceof SettingsRolledBack)) throw error
    throw new AuthSettingsError('The sign-in service did not start with these settings. The previous settings are back in place.')
  }
}
