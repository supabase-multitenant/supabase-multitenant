import { NextRequest, NextResponse } from 'next/server'

import { getSessionUser } from '@/lib/auth'
import { listAccessibleOrganizationIds } from '@/lib/access'
import { prisma } from '@/lib/db'

/**
 * Search the things this person can open.
 *
 * Backs the ⌘K dialog. Two rules shape it:
 *
 *  - **Only what the caller may open.** Organizations come from `listAccessibleOrganizationIds`
 *    (owned or joined) and projects are restricted to those organizations — plus the caller's own
 *    organization-less projects, which exist from before organizations did. The UI never filters
 *    results for safety; the query does.
 *  - **Nothing to show is not the same as an error.** An empty or whitespace query returns empty
 *    lists, never invented "recent" rows, and a query that matches nothing returns empty lists with
 *    200 — the dialog says so in words.
 */

const MAX_QUERY_LENGTH = 120
const MAX_RESULTS_PER_KIND = 8

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY_LENGTH)
    if (!q) {
      return NextResponse.json({ query: '', organizations: [], projects: [] })
    }

    const organizationIds = await listAccessibleOrganizationIds(user.id)
    const match = [
      { name: { contains: q, mode: 'insensitive' as const } },
      { slug: { contains: q, mode: 'insensitive' as const } },
    ]

    const [organizations, projects] = await Promise.all([
      organizationIds.length === 0
        ? Promise.resolve([])
        : prisma.organization.findMany({
            where: { id: { in: organizationIds }, OR: match },
            select: { id: true, name: true, slug: true },
            orderBy: { name: 'asc' },
            take: MAX_RESULTS_PER_KIND,
          }),
      prisma.project.findMany({
        where: {
          OR: [
            { organizationId: { in: organizationIds } },
            { organizationId: null, ownerId: user.id },
          ],
          AND: match,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          organizationId: true,
          organization: { select: { id: true, name: true, slug: true } },
        },
        orderBy: [{ name: 'asc' }],
        take: MAX_RESULTS_PER_KIND,
      }),
    ])

    return NextResponse.json({ query: q, organizations, projects })
  } catch (error) {
    console.error('Search error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
