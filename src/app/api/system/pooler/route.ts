import { NextRequest, NextResponse } from 'next/server'
import { requirePanelOwner } from '@/lib/access'
import { disablePooler, enablePooler, poolerCertificate, poolerEnabled, sessionPort, transactionPort } from '@/lib/pooler'

/** GET: whether the shared pooler is on. POST `{"enabled": true|false}`: switch it. Panel owner only. */
export async function GET(request: NextRequest) {
  const owner = await requirePanelOwner(request)
  if (owner.response) return owner.response
  return NextResponse.json({
    enabled: await poolerEnabled(),
    host: '127.0.0.1',
    sessionPort: sessionPort(),
    transactionPort: transactionPort(),
    user: 'postgres.<project>',
    certificate: await poolerCertificate(),
  })
}

export async function POST(request: NextRequest) {
  const owner = await requirePanelOwner(request)
  if (owner.response) return owner.response
  const body = await request.json().catch(() => ({}))
  if (typeof body?.enabled !== 'boolean') {
    return NextResponse.json({ error: '`enabled` must be true or false' }, { status: 400 })
  }
  try {
    if (body.enabled) return NextResponse.json({ enabled: true, ...(await enablePooler()) })
    await disablePooler()
    return NextResponse.json({ enabled: false })
  } catch (error) {
    console.error('pooler:', error)
    return NextResponse.json({ error: 'The pooler could not be switched; see the panel log' }, { status: 500 })
  }
}
