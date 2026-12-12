import { redirect } from 'next/navigation'

import { AppTopbar } from '@/components/app-topbar'
import { getSessionUser } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { MIN_PASSWORD_LENGTH } from '@/lib/password-reset'
import { isSystemAdmin } from '@/lib/system-admin'
import { AccountClient } from './account-client'

export const dynamic = 'force-dynamic'

/**
 * The signed-in person's own account.
 *
 * Everything on this page belongs to the caller, and nothing on it is scoped to an organization.
 * The record is read here (not through an API) so the page renders with real values on first
 * paint; mutations go through `/api/account` and `/api/account/password`, which take the user id
 * from the session rather than from the request.
 */
export default async function AccountPage() {
  const sessionUser = await getSessionUser()
  if (!sessionUser) redirect('/auth/login?next=/account')

  const record = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      password: true,
      createdAt: true,
      accounts: { select: { provider: true } },
    },
  })
  if (!record) redirect('/auth/login')

  return (
    <div className="min-h-screen bg-background">
      <AppTopbar
        crumbs={[{ label: 'Account' }]}
        user={{ email: record.email, name: record.name, role: record.role }}
      />
      <main className="mx-auto w-full max-w-3xl px-6 py-10">
        <AccountClient
          user={{
            name: record.name,
            email: record.email,
            role: record.role,
            createdAt: record.createdAt.toISOString(),
            hasPassword: Boolean(record.password),
            oauthProviders: [...new Set(record.accounts.map((account) => account.provider))],
          }}
          canManageTokens={isSystemAdmin(record.role)}
          minPasswordLength={MIN_PASSWORD_LENGTH}
        />
      </main>
    </div>
  )
}
