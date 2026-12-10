# Feature Specification: Users, roles and RBAC

**Feature Directory**: `specs/004-users-roles-rbac`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: 7 of 9 issues are closed; invitations by email and server-side session revocation remain. 2 open / 7 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Users, Roles & RBAC**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

owner/admin/member enforced on every route; team + invites UI.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#76](https://github.com/supabase-multitenant/supabase-multitenant/issues/76) | Security: server-side session revocation — JWT strategy cannot revoke | open | P1 | auth, security |
| [#38](https://github.com/supabase-multitenant/supabase-multitenant/issues/38) | Email invitations (nodemailer) + accept-invite page + token | open | P2 | auth, rbac |
| [#39](https://github.com/supabase-multitenant/supabase-multitenant/issues/39) | Audit log for role/permission changes | closed | P1 | rbac, security |
| [#33](https://github.com/supabase-multitenant/supabase-multitenant/issues/33) | Define role model + permission matrix (owner/admin/member x actions) | closed | P2 | rbac |
| [#34](https://github.com/supabase-multitenant/supabase-multitenant/issues/34) | Authorization helpers requireRole/requirePermission + unit tests | closed | P2 | rbac |
| [#35](https://github.com/supabase-multitenant/supabase-multitenant/issues/35) | Enforce roles on project routes (create/delete/deploy/env/domain) | closed | P2 | rbac |
| [#36](https://github.com/supabase-multitenant/supabase-multitenant/issues/36) | Team API: list / invite / change-role / remove | closed | P2 | auth, rbac |
| [#37](https://github.com/supabase-multitenant/supabase-multitenant/issues/37) | Team UI (Supabase-like Team page) | closed | P2 | rbac, ux |
| [#40](https://github.com/supabase-multitenant/supabase-multitenant/issues/40) | Tests: RBAC matrix (role x action) | closed | P2 | rbac |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Security: server-side session revocation — JWT strategy cannot revoke (P1) — [#76](https://github.com/supabase-multitenant/supabase-multitenant/issues/76), open

Auth.js only supports the **Credentials** provider with the **JWT** session strategy
(database sessions are unsupported with Credentials). JWT sessions are stateless, so:
- "sign out everywhere" cannot invalidate issued tokens;
- disabling a user only takes effect on the next JWT refresh (already partially mitigated by
  the DB re-check in the `jwt` callback in `src/auth.ts`).

**Acceptance**:

- Bumping `sessionVersion` invalidates existing sessions within one refresh.
- Covered by a test.

### US2 - Email invitations (nodemailer) + accept-invite page + token (P2) — [#38](https://github.com/supabase-multitenant/supabase-multitenant/issues/38), open

**Acceptance**:

- Invitee accepts -> member row created with the invited role.

### US3 - Audit log for role/permission changes (P1) — [#39](https://github.com/supabase-multitenant/supabase-multitenant/issues/39), done (closed)

**Acceptance**:

- Admin can see recent security-relevant events.

### US4 - Define role model + permission matrix (owner/admin/member x actions) (P2) — [#33](https://github.com/supabase-multitenant/supabase-multitenant/issues/33), done (closed)

**Acceptance**:

- Matrix committed in `docs/`; used by `requireRole`.

### US5 - Authorization helpers requireRole/requirePermission + unit tests (P2) — [#34](https://github.com/supabase-multitenant/supabase-multitenant/issues/34), done (closed)

**Acceptance**:

- Unit tests for allow/deny per role; 403 on insufficient role.

### US6 - Enforce roles on project routes (create/delete/deploy/env/domain) (P2) — [#35](https://github.com/supabase-multitenant/supabase-multitenant/issues/35), done (closed)

**Acceptance**:

- RBAC matrix test passes for each route x role.

### US7 - Team API: list / invite / change-role / remove (P2) — [#36](https://github.com/supabase-multitenant/supabase-multitenant/issues/36), done (closed)

**Acceptance**:

- Endpoints scoped to the caller's org; owner-only for role changes to/from owner.

### US8 - Team UI (Supabase-like Team page) (P2) — [#37](https://github.com/supabase-multitenant/supabase-multitenant/issues/37), done (closed)

**Acceptance**:

- Owner can change roles in the UI; changes persist + audited.

### US9 - Tests: RBAC matrix (role x action) (P2) — [#40](https://github.com/supabase-multitenant/supabase-multitenant/issues/40), done (closed)

**Acceptance**:

- Table-driven test asserting allow/deny for every cell.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #76 (Security: server-side session revocation — JWT strategy cannot revoke).
- **FR-002**: The system MUST satisfy the acceptance test of #38 (Email invitations (nodemailer) + accept-invite page + token).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
