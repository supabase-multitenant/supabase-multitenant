/**
 * Account settings (the person's own record).
 *
 * These are the parts of `/account` that can be decided without a database: the shape of a display
 * name, and the sentence that tells someone what changing their password does *not* do. Keeping
 * them here means the route and its tests agree on the rules.
 */

export const MAX_DISPLAY_NAME_LENGTH = 80

export type DisplayNameCheck =
  | { ok: true; value: string | null }
  | { ok: false; error: string }

/**
 * Normalise a submitted display name.
 *
 * An empty name is allowed and stored as `null`: the panel falls back to the email address, which
 * is what an account shows before anyone has set a name. Runs of whitespace collapse to one space,
 * so "Ada   Lovelace" and "Ada Lovelace" are the same person, not two spellings to reconcile.
 */
export function normalizeDisplayName(input: unknown): DisplayNameCheck {
  if (typeof input !== 'string') {
    return { ok: false, error: 'A name must be text.' }
  }
  const value = input.replace(/\s+/g, ' ').trim()
  if (value.length === 0) return { ok: true, value: null }
  if (value.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      ok: false,
      error: `A name can be at most ${MAX_DISPLAY_NAME_LENGTH} characters.`,
    }
  }
  return { ok: true, value }
}

/**
 * Said after a password change, because it is true and easy to get wrong.
 *
 * Sessions are signed JWTs, so changing the password does not sign other devices out. A password
 * reset says the same thing in its own message; neither pretends to revoke sessions.
 */
export const PASSWORD_CHANGE_SESSION_NOTE =
  'Your password has been changed. Other signed-in sessions remain valid until they expire: the session is a signed cookie and cannot be revoked from here.'
