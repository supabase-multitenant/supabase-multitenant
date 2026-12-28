import { prisma } from './db'
import { loadOrgAccess } from './access'
import { hasPermission } from './authz'

/**
 * May this user open this project's Studio?
 *
 * Studio works with the service key and runs arbitrary SQL, so it needs `db:sql`. A read-only role
 * cannot be given a read-only Studio.
 */
export async function canOpenStudio(userId: string, slug: string): Promise<boolean> {
  const [user, project] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { disabled: true } }),
    prisma.project.findUnique({ where: { slug }, select: { ownerId: true, organizationId: true } }),
  ])
  if (!user || user.disabled || !project) return false
  if (!project.organizationId) return project.ownerId === userId
  const access = await loadOrgAccess(userId, project.organizationId)
  return Boolean(access && hasPermission(access.permissions, 'db:sql'))
}
