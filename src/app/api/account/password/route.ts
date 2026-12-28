import { revokeByUser } from '@/lib/studio-session'
import { NextRequest, NextResponse } from 'next/server'

import { getSessionUser, hashPassword, verifyPassword } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { recordAudit } from '@/lib/access'
import { PASSWORD_CHANGE_SESSION_NOTE } from '@/lib/account'
import { validateNewPassword } from '@/lib/password-reset'

/**
 * Change your own password.
 *
 * The current password is required even though the caller already holds a session: a borrowed
 * laptop or an unlocked screen must not be enough to lock the owner out. The address and the
 * new hash are read from and written to the caller's own row — again, no id comes from the body.
 *
 * Accounts that sign in through Google or GitHub have no password (`users.password` is null).
 * They get a sentence saying so rather than a form that cannot work.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = (await request.json().catch(() => ({}))) as {
      currentPassword?: unknown
      newPassword?: unknown
    }
    const currentPassword =
      typeof body.currentPassword === 'string' ? body.currentPassword : ''

    const record = await prisma.user.findUnique({
      where: { id: user.id },
      select: { password: true, disabled: true },
    })
    if (!record || record.disabled) {
      return NextResponse.json({ error: 'This account is not available.' }, { status: 403 })
    }
    if (!record.password) {
      return NextResponse.json(
        {
          error:
            'This account signs in with Google or GitHub, so it has no password to change. Use that provider to sign in.',
        },
        { status: 400 }
      )
    }

    if (!currentPassword) {
      return NextResponse.json({ error: 'Enter your current password.' }, { status: 400 })
    }
    // Verify before revealing anything about the new password's policy: the current password is the
    // gate, and it opens first.
    const matches = await verifyPassword(currentPassword, record.password)
    if (!matches) {
      return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 400 })
    }

    const next = validateNewPassword(body.newPassword)
    if (!next.ok) {
      return NextResponse.json({ error: next.reason }, { status: 400 })
    }

    const hashed = await hashPassword(body.newPassword as string)
    await prisma.user.update({ where: { id: user.id }, data: { password: hashed } })
    revokeByUser(user.id)

    await recordAudit({
      action: 'account.password_changed',
      targetType: 'user',
      targetId: user.id,
      actorId: user.id,
      actorEmail: user.email,
    })

    return NextResponse.json({ success: true, message: PASSWORD_CHANGE_SESSION_NOTE })
  } catch (error) {
    console.error('Change password error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
