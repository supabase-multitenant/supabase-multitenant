import { NextRequest, NextResponse } from 'next/server'
import { recordAudit } from '@/lib/access'
import { prisma } from '@/lib/db'
import { canOpenStudio } from '@/lib/studio-access'
import {
  STUDIO_COOKIE,
  STUDIO_SESSION_TTL_MS,
  STUDIO_STATE_COOKIE,
  createStudioSession,
  redeemTicket,
  safeStudioPath,
} from '@/lib/studio-session'

/** Studio-host side of the sign-in, reached as `/__studio/auth` (see middleware.ts). */
export async function POST(request: NextRequest) {
  const slug = request.headers.get('x-studio-gateway')?.split('/').filter(Boolean).pop() ?? ''
  const form = await request.formData().catch(() => null)
  const state = request.cookies.get(STUDIO_STATE_COOKIE)?.value ?? ''
  const grant = redeemTicket(String(form?.get('ticket') ?? ''), { slug, state })

  if (!grant || !(await canOpenStudio(grant.userId, grant.slug))) {
    return NextResponse.json(
      { error: 'Studio sign-in expired or not allowed. Open the Studio again from the panel.' },
      { status: 403 }
    )
  }

  const project = await prisma.project.findUnique({
    where: { slug: grant.slug },
    select: { id: true, organizationId: true },
  })
  await recordAudit({
    action: 'project.studio.opened',
    organizationId: project?.organizationId,
    actorId: grant.userId,
    targetType: 'project',
    targetId: project?.id,
  })

  const response = new NextResponse(null, {
    status: 303,
    headers: {
      location: safeStudioPath(String(form?.get('next') ?? '/')),
      'cache-control': 'no-store',
    },
  })
  response.cookies.set(STUDIO_COOKIE, createStudioSession(grant), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: STUDIO_SESSION_TTL_MS / 1000,
  })
  response.cookies.set(STUDIO_STATE_COOKIE, '', { secure: true, path: '/', maxAge: 0 })
  return response
}
