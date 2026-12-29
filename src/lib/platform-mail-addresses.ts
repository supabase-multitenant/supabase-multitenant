import { prisma } from './db'

/** Who platform mail may go to: the organization's owner and members, or the project's owner. */
export async function platformMailAddresses(organizationId: string | null | undefined, ownerId: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: organizationId
      ? { OR: [{ organizations: { some: { id: organizationId } } }, { organizationMembers: { some: { organizationId } } }] }
      : { id: ownerId },
    select: { email: true },
  })
  return [...new Set(users.map((user) => user.email.toLowerCase()))].filter((email) => !/[,\s'"$#]/.test(email)).sort()
}
