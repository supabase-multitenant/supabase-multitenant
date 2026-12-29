import { NextRequest, NextResponse } from 'next/server'
import { resolveCookieDomain } from '@/lib/cookie-domain'
import { isForeignOriginWrite } from '@/lib/request-origin'
import { SESSION_COOKIE_NAME, legacyCookiesToClear } from '@/lib/session-cookie'

// The parent domain earlier releases scoped the session to, so the cleanup below can expire
// those cookies.
// Named explicitly only: derived from the panel's host it can be a domain shared with sites that are
// none of this application's business, and expiring a cookie there would sign their users out.
const sessionCookieDomain = resolveCookieDomain({ explicit: process.env.AUTH_COOKIE_DOMAIN })

// App-level auth gate + Studio host router.
//
// 1. State-changing requests from another origin are refused (lib/request-origin.ts).
//
// 2. Panel UI gating (server-side). /dashboard was previously client-guarded
//    only; this enforces the panel's own session cookie before the page serves.
//
// 3. Per-project Studio subdomain. Traefik injects the header
//    `x-studio-gateway: /gateway/studio/<slug>`. Everything there is REWRITTEN
//    (not redirected) to the gateway, so Studio's absolute asset paths resolve
//    at the subdomain root. The panel's pages and API are not served on a
//    Studio host; the gateway route does the sign-in.
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const gwPrefix = request.headers.get('x-studio-gateway')
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value)

  const foreign = isForeignOriginWrite({
    method: request.method,
    pathname,
    origin: request.headers.get('origin'),
    host: request.headers.get('host'),
    panelUrl: process.env.AUTH_URL,
  })
  if (foreign) {
    return NextResponse.json({ error: 'Request from another origin refused.' }, { status: 403 })
  }

  // Cookies this application no longer reads are expired on the way out. Nothing depends on them —
  // the session cookie is a different name now — so this is hygiene: it stops every request carrying
  // a dead cookie forever, and it means a session list shows one session cookie rather than two.
  //
  // `Set-Cookie` without a `Domain` cannot delete a domain-scoped cookie, so the domain form is
  // the one that ends up on the response when there is a parent domain.
  const staleCookies = legacyCookiesToClear(request.cookies.getAll().map((c) => c.name))
  const finish = (response: NextResponse): NextResponse => {
    for (const name of staleCookies) {
      response.cookies.set(name, '', { path: '/', maxAge: 0 })
      if (sessionCookieDomain) {
        response.cookies.set(name, '', { path: '/', maxAge: 0, domain: sessionCookieDomain })
      }
    }
    return response
  }

  // --- Studio subdomain (header injected by Traefik) ----------------------
  if (gwPrefix) {
    const url = request.nextUrl.clone()
    if (pathname === '/__studio/auth') {
      url.pathname = '/api/studio-auth/finish'
      return finish(NextResponse.rewrite(url))
    }
    if (pathname === gwPrefix || pathname.startsWith(`${gwPrefix}/`)) {
      return finish(NextResponse.next())
    }
    // No trailing slash on the bare root (Next would 308-normalize it back
    // into a redirect loop).
    url.pathname = pathname === '/' ? gwPrefix : `${gwPrefix}${pathname}`
    return finish(NextResponse.rewrite(url))
  }

  // --- Panel UI -----------------------------------------------------------
  if (pathname.startsWith('/auth/login') || pathname.startsWith('/auth/register')) {
    return finish(NextResponse.next())
  }
  if (pathname.startsWith('/dashboard') || pathname.startsWith('/gateway')) {
    if (!hasSession) {
      const loginUrl = new URL('/auth/login', request.url)
      loginUrl.searchParams.set('next', pathname)
      return finish(NextResponse.redirect(loginUrl))
    }
  }
  return finish(NextResponse.next())
}

export const config = {
  matcher: ['/((?!favicon.ico).*)'],
}
