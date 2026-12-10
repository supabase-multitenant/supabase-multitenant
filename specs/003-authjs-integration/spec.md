# Feature Specification: Auth.js v5 integration

**Feature Directory**: `specs/003-authjs-integration`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: `next-auth@5` beta and `@auth/prisma-adapter` are already in `package.json`; most issues look built but are still open on GitHub. Check with `/speckit-converge`, then close what's done. 11 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Auth.js Integration**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Auth.js v5 replaces the bespoke session auth; admin migrated.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#27](https://github.com/supabase-multitenant/supabase-multitenant/issues/27) | Session cookie hardening + configurable domain for subdomain SSO | open | P1 | auth, security, deferred |
| [#22](https://github.com/supabase-multitenant/supabase-multitenant/issues/22) | deps: upgrade next-auth v4 -> v5 (@beta) and add @auth/prisma-adapter | open | P2 | auth |
| [#23](https://github.com/supabase-multitenant/supabase-multitenant/issues/23) | Prisma: add Auth.js models (Account, Session, VerificationToken) + User.role/emailVerified/image | open | P2 | auth |
| [#24](https://github.com/supabase-multitenant/supabase-multitenant/issues/24) | Implement Auth.js config (providers, adapter, callbacks, session strategy) | open | P2 | auth |
| [#25](https://github.com/supabase-multitenant/supabase-multitenant/issues/25) | Credentials provider with bcryptjs (preserve existing password hashes) | open | P2 | auth |
| [#26](https://github.com/supabase-multitenant/supabase-multitenant/issues/26) | GitHub OAuth provider + env config + docs | open | P2 | auth |
| [#28](https://github.com/supabase-multitenant/supabase-multitenant/issues/28) | Migrate API routes from bespoke validateSession to Auth.js auth() | open | P2 | auth |
| [#29](https://github.com/supabase-multitenant/supabase-multitenant/issues/29) | Migrate existing admin (webboxes.com@gmail.com) into Auth.js User with role=owner | open | P2 | auth |
| [#30](https://github.com/supabase-multitenant/supabase-multitenant/issues/30) | Wire login/register/logout pages to Auth.js | open | P2 | auth, ux |
| [#31](https://github.com/supabase-multitenant/supabase-multitenant/issues/31) | Retire legacy session tables/code; update tests | open | P2 | auth |
| [#32](https://github.com/supabase-multitenant/supabase-multitenant/issues/32) | Tests: credentials login, session gate, logout, OAuth callback (mocked) | open | P2 | auth |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Session cookie hardening + configurable domain for subdomain SSO (P1) — [#27](https://github.com/supabase-multitenant/supabase-multitenant/issues/27), open

**Acceptance**:

- Session shared across panel + Studio subdomain; verified with curl cookie jar.

### US2 - deps: upgrade next-auth v4 -> v5 (@beta) and add @auth/prisma-adapter (P2) — [#22](https://github.com/supabase-multitenant/supabase-multitenant/issues/22), open

**Acceptance**:

- `package.json` updated; `tsc --noEmit` clean; `npm test` green.

### US3 - Prisma: add Auth.js models (Account, Session, VerificationToken) + User.role/emailVerified/image (P2) — [#23](https://github.com/supabase-multitenant/supabase-multitenant/issues/23), open

**Acceptance**:

- `prisma db push` clean; migration tested against a throwaway DB; admin row preserved.

### US4 - Implement Auth.js config (providers, adapter, callbacks, session strategy) (P2) — [#24](https://github.com/supabase-multitenant/supabase-multitenant/issues/24), open

**Acceptance**:

- `auth()` returns `{user:{id,email,role}}`; route handler `[...nextauth]` mounted.

### US5 - Credentials provider with bcryptjs (preserve existing password hashes) (P2) — [#25](https://github.com/supabase-multitenant/supabase-multitenant/issues/25), open

**Acceptance**:

- Existing `webboxes.com@gmail.com` can sign in via Credentials.

### US6 - GitHub OAuth provider + env config + docs (P2) — [#26](https://github.com/supabase-multitenant/supabase-multitenant/issues/26), open

**Acceptance**:

- OAuth callback creates/links an Account row; `.env.example` updated.

### US7 - Migrate API routes from bespoke validateSession to Auth.js auth() (P2) — [#28](https://github.com/supabase-multitenant/supabase-multitenant/issues/28), open

**Acceptance**:

- No `validateSession` references remain; every protected route returns 401 without a session and 200 with one.

### US8 - Migrate existing admin (webboxes.com@gmail.com) into Auth.js User with role=owner (P2) — [#29](https://github.com/supabase-multitenant/supabase-multitenant/issues/29), open

**Acceptance**:

- Production admin signs in unchanged; role visible in session.

### US9 - Wire login/register/logout pages to Auth.js (P2) — [#30](https://github.com/supabase-multitenant/supabase-multitenant/issues/30), open

**Acceptance**:

- End-to-end sign-in/out in the browser; redirect to `next` works.

### US10 - Retire legacy session tables/code; update tests (P2) — [#31](https://github.com/supabase-multitenant/supabase-multitenant/issues/31), open

**Acceptance**:

- No dead auth code; test suite updated; `git grep validateSession` is empty.

### US11 - Tests: credentials login, session gate, logout, OAuth callback (mocked) (P2) — [#32](https://github.com/supabase-multitenant/supabase-multitenant/issues/32), open

**Acceptance**:

- Vitest suite covering the four flows; CI-green locally.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #27 (Session cookie hardening + configurable domain for subdomain SSO).
- **FR-002**: The system MUST satisfy the acceptance test of #22 (deps: upgrade next-auth v4 -> v5 (@beta) and add @auth/prisma-adapter).
- **FR-003**: The system MUST satisfy the acceptance test of #23 (Prisma: add Auth.js models (Account, Session, VerificationToken) + User.role/emailVerified/image).
- **FR-004**: The system MUST satisfy the acceptance test of #24 (Implement Auth.js config (providers, adapter, callbacks, session strategy)).
- **FR-005**: The system MUST satisfy the acceptance test of #25 (Credentials provider with bcryptjs (preserve existing password hashes)).
- **FR-006**: The system MUST satisfy the acceptance test of #26 (GitHub OAuth provider + env config + docs).
- **FR-007**: The system MUST satisfy the acceptance test of #28 (Migrate API routes from bespoke validateSession to Auth.js auth()).
- **FR-008**: The system MUST satisfy the acceptance test of #29 (Migrate existing admin (webboxes.com@gmail.com) into Auth.js User with role=owner).
- **FR-009**: The system MUST satisfy the acceptance test of #30 (Wire login/register/logout pages to Auth.js).
- **FR-010**: The system MUST satisfy the acceptance test of #31 (Retire legacy session tables/code; update tests).
- **FR-011**: The system MUST satisfy the acceptance test of #32 (Tests: credentials login, session gate, logout, OAuth callback (mocked)).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
