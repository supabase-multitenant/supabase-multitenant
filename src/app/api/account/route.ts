import { NextRequest, NextResponse } from 'next/server'

import { getSessionUser } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { recordAudit } from '@/lib/access'
import { normalizeDisplayName } from '@/lib/account'

/**
 * The caller's own account.
 *
 * `PATCH /api/account` changes the display name. The session decides whose row is written; the
 * body never carries a user id, so there is no way to aim this at somebody else's account.
 * Changing the sign-in address is deliberately not here: it needs to prove ownership of the new
 * address before it can take effect, which is a flow of its own rather than a field in a form.
 */

export async function PATCH(request: NextRequest) {
  try {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json().catch(() => ({}))
    const name = normalizeDisplayName((body as { name?: unknown }).name)
    if (!name.ok) return NextResponse.json({ error: name.error }, { status: 400 })

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { name: name.value },
      select: { id: true, name: true, email: true },
    })

    await recordAudit({
      action: 'account.profile_updated',
      targetType: 'user',
      targetId: user.id,
      actorId: user.id,
      actorEmail: user.email,
      metadata: { field: 'name' },
    })

    return NextResponse.json({ user: updated })
  } catch (error) {
    console.error('Update account error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
