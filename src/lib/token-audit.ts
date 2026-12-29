import { prisma } from '@/lib/db'

/** The audit row of a change made through a platform route. A failed write never fails the change. */
export async function recordTokenAudit(
  actor: { userId: string; kind: string },
  action: string,
  projectId: string,
  metadata: Record<string, string | number | boolean>
): Promise<void> {
  await prisma.auditLog
    .create({
      data: { action, targetType: 'project', targetId: projectId, actorId: actor.userId, metadata: { ...metadata, via: actor.kind } },
    })
    .catch(() => undefined)
}
