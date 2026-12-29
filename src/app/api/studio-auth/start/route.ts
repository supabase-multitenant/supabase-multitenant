import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { canOpenStudio } from '@/lib/studio-access'
import { issueTicket, safeStudioPath } from '@/lib/studio-session'

/**
 * Panel side of the Studio sign-in. Answers with a form that POSTs a ticket to the Studio host, so
 * the ticket is never part of a URL, a log line, a Referer or browser history.
 */

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get('slug') ?? ''
  const state = request.nextUrl.searchParams.get('state') ?? ''
  const next = safeStudioPath(request.nextUrl.searchParams.get('next'))

  const session = await auth()
  if (!session?.user?.id) {
    const back = `${request.nextUrl.pathname}${request.nextUrl.search}`
    return new Response(null, {
      status: 307,
      headers: { location: `/auth/login?next=${encodeURIComponent(back)}` },
    })
  }
  if (!state || !(await canOpenStudio(session.user.id, slug))) {
    return NextResponse.json({ error: 'You do not have access to this Studio.' }, { status: 403 })
  }

  const project = await prisma.project.findUnique({
    where: { slug },
    select: { studioDomain: true, envVars: { where: { key: 'GW_STUDIO_HOST' }, select: { value: true } } },
  })
  // Back to the host that asked, if it is one of this project's two; the ticket goes nowhere else.
  const asked = request.nextUrl.searchParams.get('host')?.toLowerCase()
  const host = asked && asked === project?.studioDomain ? asked : project?.envVars[0]?.value
  if (!host) {
    return NextResponse.json({ error: 'This project has no Studio host.' }, { status: 409 })
  }

  const ticket = issueTicket(
    { userId: session.user.id, panelSessionId: session.user.sessionId ?? '', slug },
    state
  )
  const html = `<!doctype html><meta charset="utf-8"><title>Opening Studio</title>
<form method="post" action="https://${escapeHtml(host)}/__studio/auth">
<input type="hidden" name="ticket" value="${escapeHtml(ticket)}">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<noscript><button type="submit">Open Studio</button></noscript>
</form><script>document.forms[0].submit()</script>`

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // `origin`, not `no-referrer`: the latter would send `Origin: null` with the form.
      'referrer-policy': 'origin',
    },
  })
}
