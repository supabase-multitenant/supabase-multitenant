import { NextRequest, NextResponse } from 'next/server'
import { recordAudit, requireOrgPermission } from '@/lib/access'
import { createInvitation, listInvitations, resolveOrigin } from '@/lib/invitations'
import { ROLE_DEFINITIONS, normalizeRole } from '@/lib/authz'
import { prisma } from '@/lib/db'
import { panelMailConfigured, sendInvitationMail } from '@/lib/panel-mail'

interface RouteContext {
  params: Promise<{ orgId: string }>
}

const INVITABLE_ROLES = ['admin', 'developer', 'viewer'] as const

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { orgId } = await params
  try {
    const auth = await requireOrgPermission(request, orgId, 'member:read')
    if (auth.response) return auth.response

    return NextResponse.json({ invitations: await listInvitations(orgId) })
  } catch (error) {
    console.error('List invitations error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * Create an invitation for someone who has no account yet.
 *
 * With the platform SMTP account configured the message is mailed and the link is not returned;
 * without it the response carries the link, which the inviter passes on. A delivery failure is
 * surfaced to the inviter (with the link, so the invitation is still usable) and audited, never
 * swallowed: the inviter must not believe the teammate was told when they were not (#155).
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { orgId } = await params
  try {
    const auth = await requireOrgPermission(request, orgId, 'member:invite')
    if (auth.response) return auth.response

    const body = await request.json().catch(() => ({}))
    const email = typeof body?.email === 'string' ? body.email : ''
    const role = typeof body?.role === 'string' ? body.role : 'viewer'
    const customRoleId = typeof body?.customRoleId === 'string' ? body.customRoleId : null

    if (!email.trim()) {
      return NextResponse.json({ error: 'An email address is required.' }, { status: 400 })
    }
    if (!customRoleId && !(INVITABLE_ROLES as readonly string[]).includes(role)) {
      return NextResponse.json(
        { error: `role must be one of: ${INVITABLE_ROLES.join(', ')}` },
        { status: 400 }
      )
    }

    const origin = resolveOrigin({
      authUrl: process.env.AUTH_URL ?? process.env.NEXTAUTH_URL,
      forwardedProto: request.headers.get('x-forwarded-proto'),
      host: request.headers.get('host'),
      fallback: request.nextUrl.origin,
    })

    const invitation = await createInvitation({
      organizationId: orgId,
      email,
      role,
      customRoleId,
      invitedById: auth.session.user.id,
      callerPermissions: auth.permissions,
      origin,
    })

    await recordAudit({
      action: 'member.invite',
      organizationId: orgId,
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      targetType: 'invitation',
      targetId: invitation.id,
      metadata: {
        email: invitation.email,
        role: invitation.role,
        customRole: invitation.customRole?.name ?? null,
      },
    })

    let mailId: string | null = null
    let mailError: string | null = null
    if (panelMailConfigured()) {
      const organization = await prisma.organization.findUnique({
        where: { id: orgId },
        select: { name: true },
      })
      try {
        const sent = await sendInvitationMail({
          to: invitation.email,
          inviteUrl: invitation.url,
          organizationName: organization?.name ?? 'the organization',
          inviterEmail: auth.session.user.email ?? '',
        })
        mailId = sent.id
      } catch (error) {
        mailError = error instanceof Error ? error.message : String(error)
        console.error('Invitation mail failed:', error)
        await recordAudit({
          action: 'member.invite_mail_failed',
          organizationId: orgId,
          actorId: auth.session.user.id,
          actorEmail: auth.session.user.email,
          targetType: 'invitation',
          targetId: invitation.id,
          metadata: { email: invitation.email },
        })
      }
    }

    const mailed = mailId !== null

    return NextResponse.json({
      invitation: {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        roleLabel: ROLE_DEFINITIONS[normalizeRole(invitation.role)].label,
        customRole: invitation.customRole,
        expiresAt: invitation.expiresAt,
      },
      delivery: mailed ? 'email' : 'link',
      ...(mailed
        ? { mail: { sent: true, id: mailId } }
        : {
            // Shown once — only the hash is stored. Also the fallback when mailing failed.
            inviteUrl: invitation.url,
            ...(mailError
              ? { warning: `The invitation email could not be sent (${mailError}). Share this link instead.` }
              : {}),
          }),
    })
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status) {
      return NextResponse.json(
        {
          error: error instanceof Error ? error.message : 'Invalid invitation',
          ...((error as { excess?: string[] }).excess
            ? { detail: `You would be granting: ${(error as { excess?: string[] }).excess?.join(', ')}` }
            : {}),
        },
        { status }
      )
    }
    console.error('Create invitation error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
