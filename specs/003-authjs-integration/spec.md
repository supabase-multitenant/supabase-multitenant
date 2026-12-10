# Feature Specification: Auth.js v5 Integration

**Tracking:** milestone 2 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/2>

**Feature Directory**: `specs/003-authjs-integration/`
**Created**: 2026-12-10
**Status**: Built, not closed. `next-auth@5` and `@auth/prisma-adapter` are in production (`src/auth.ts`), with Credentials, GitHub and Google providers and the JWT strategy. All 11 issues are still open on GitHub. Two things remain: the legacy `validateSession` helper is still referenced, and the cookie-domain story needs checking against #27.
**Authority**: `.specify/memory/constitution.md`, ADR-0001 (`docs/adr/0001-authjs.md`)
**Input**: Milestone description: "Auth.js v5 replaces the bespoke session auth; admin migrated." Issues #22–#32.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The existing admin signs in unchanged after the migration (Priority: P1)

The platform owner signs in with the same email and password as before the switch. Their bcrypt hash was preserved, and their role shows up in the session (#25, #29).

**Why this priority**: a migration that locks out the only admin is an outage.

**Independent Test**: on a copy of the production control-plane DB, run the migration and sign in with the existing credentials. `auth()` returns `{id, email, role: owner}`.

**Acceptance Scenarios**:

1. **Given** a `$2b$12$` bcrypt hash from the legacy system, **When** the user signs in through the Credentials provider, **Then** sign-in succeeds.
2. **Given** the migrated admin, **When** the session is read server-side, **Then** the role is `owner` and `emailVerified` is set.

---

### User Story 2 - One auth path for every route and page (Priority: P1)

Every protected API route and page uses Auth.js `auth()`. There's no second, bespoke session check (#24, #28, #30, #31).

**Why this priority**: two auth paths means two places to get it wrong, and the legacy path can't be revoked or audited the same way.

**Independent Test**: `git grep validateSession` is empty. Every protected route returns 401 without a session and 2xx with one.

**Acceptance Scenarios**:

1. **Given** no session, **When** any `src/app/api/**` mutating route is called, **Then** it returns 401. Platform-token routes return 401 without a valid bearer token.
2. **Given** the login, register and logout pages, **When** a user signs in, **Then** they're redirected to the `next` target, and logout clears the session.
3. **Given** the legacy `sessions` table and helpers, **When** the migration is verified, **Then** they're removed and the test suite is updated.

---

### User Story 3 - Social sign-in for the panel (Priority: P2)

A user can choose "Continue with GitHub" or "Continue with Google" when the provider is configured. The button is hidden when it isn't (#26, plus #110 for Google).

**Why this priority**: a convenience and team-onboarding feature. Credentials already works.

**Independent Test**: with `AUTH_GITHUB_ID/SECRET` set, the OAuth callback creates or links an `Account` row. With the values unset, the button doesn't render.

**Acceptance Scenarios**:

1. **Given** GitHub is configured, **When** a user completes the callback, **Then** an `Account` row is linked to their `User`.
2. **Given** the panel runs behind the proxy, **When** a callback redirects, **Then** it uses the public origin (`AUTH_URL`), never `localhost` (#77, closed).

---

### User Story 4 - One login covers the panel and every project's Studio (Priority: P2)

The session cookie is hardened (httpOnly, secure, sameSite=lax) and scoped so one sign-in works across the panel and `<slug>` Studio hosts (#27).

**Why this priority**: without it, every Studio visit asks the user to sign in again.

**Independent Test**: with a curl cookie jar, sign in on the panel host, then request a project's Studio host and get 200 rather than a redirect to login.

---

### Edge Cases

- A user disabled while holding a valid JWT: the `jwt` callback re-reads the DB. Full revocation is #76 in spec 004.
- A GitHub account whose email matches an existing credentials user: linking rules must not allow an account takeover.
- Cookie name collisions with the legacy cookie. Fixed in `9fd2000` by renaming the cookie.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The panel MUST authenticate exclusively through Auth.js v5 (`src/auth.ts`).
- **FR-002**: Existing bcrypt password hashes MUST keep working.
- **FR-003**: The session MUST carry `id`, `email` and `role`. System authority is re-read from the DB on each request, never trusted from the token.
- **FR-004**: OAuth providers MUST appear only when fully configured.
- **FR-005**: The session cookie MUST be httpOnly and secure, with a configurable parent domain.
- **FR-006**: No legacy session code may remain.

### Key Entities

- **User**: account with `role`, `emailVerified`, `image`, `disabled`.
- **Account**: a linked OAuth identity.
- **VerificationToken**: Auth.js tokens.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `git grep validateSession` returns nothing.
- **SC-002**: The Vitest suite covers credentials login, the session gate, logout and the mocked OAuth callback (#32).
- **SC-003**: All 11 milestone issues are closed with evidence.

## Assumptions

- The JWT strategy is final for Credentials (ADR-0001). Revocation is handled by `sessionVersion` (#76, spec 004).

## Notes

- Verified 2026-12-10: `src/auth.ts` imports the Google and GitHub providers and sets `session: { strategy: 'jwt', maxAge: 24h }`. `validateSession` is still referenced in `src/lib/api-auth.ts`, `src/lib/auth.ts` and the Studio gateway route, which blocks #28 and #31.
- Related commits: `5d8821b` (one session across panel and Studio), `9fd2000` (cookie rename), `1ea246e` (invite-gated registration).
- Issue map: US1 #25 #29 · US2 #22 #23 #24 #28 #30 #31 #32 · US3 #26 #110 · US4 #27.
