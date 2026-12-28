import { NextRequest, NextResponse } from 'next/server'
import { recordAudit, requirePanelOwner } from '@/lib/access'
import { prisma } from '@/lib/db'
import { POOL_SIZE_LIMIT, disablePooler, enablePooler, setPoolSize, validPoolSize, poolerCertificate, poolerEnabled, sessionPort, transactionPort } from '@/lib/pooler'

/** GET: whether the shared pooler is on. POST `{"enabled": true|false}` switches it,
 * `{"project": "<slug>", "poolSize": n}` sizes one project's pool. Panel owner only. */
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
  if (typeof body?.project === 'string') {
    if (!validPoolSize(body.poolSize)) {
      return NextResponse.json({ error: `\`poolSize\` must be 1 to ${POOL_SIZE_LIMIT}` }, { status: 400 })
    }
    const project = await prisma.project.findUnique({ where: { slug: body.project } })
    if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    await setPoolSize(project.slug, body.poolSize)
    await recordAudit({
      action: 'project.pooler.pool_size',
      organizationId: project.organizationId,
      actorId: owner.session.user.id,
      targetType: 'project',
      targetId: project.id,
      metadata: { poolSize: body.poolSize },
    })
    return NextResponse.json({ project: project.slug, poolSize: body.poolSize })
  }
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
