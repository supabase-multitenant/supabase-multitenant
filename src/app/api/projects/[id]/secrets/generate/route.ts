import { NextRequest, NextResponse } from 'next/server'

import { requireProjectPermission } from '@/lib/access'
import { freshProjectSecrets, hasDatabase } from '@/lib/fresh-secrets'

/** POST: new secrets for the configure form. Nothing is saved until the form is. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await requireProjectPermission(request, id, 'env:write')
  if (auth.response) return auth.response
  if (await hasDatabase(auth.project.slug)) {
    return NextResponse.json(
      { error: 'This project already has a database, which keeps its password. To replace the API keys, rotate them.' },
      { status: 409 }
    )
  }
  return NextResponse.json({ secrets: freshProjectSecrets() })
}
