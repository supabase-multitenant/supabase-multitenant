import { NextRequest } from 'next/server'

import { servedBody } from '@/lib/mail-templates'

/** Fetched by a project's auth service, which has no session: the unguessable `t` is the permission. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params
  const body = await servedBody(id, kind, request.nextUrl.searchParams.get('t') ?? '')
  if (body === null) return new Response('Not found', { status: 404 })
  return new Response(body, {
    headers: {
      // Plain text, so that nobody can make a browser run it on the panel's address.
      'content-type': 'text/plain; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    },
  })
}
