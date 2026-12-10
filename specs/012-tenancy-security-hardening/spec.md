# Feature Specification: Tenancy and security hardening

**Feature Directory**: `specs/012-tenancy-security-hardening`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: open; nothing started. 11 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub issues without a milestone. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Hardening work from the multi-tenant security review (issues prefixed `MK:`): authorization enforced in the database, MFA and step-up, invitation lifecycle, an admin area and audit surfaces.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#133](https://github.com/supabase-multitenant/supabase-multitenant/issues/133) | MK: enforce authorization in the database, not only in application code | open | P1 | rbac, security, platform |
| [#134](https://github.com/supabase-multitenant/supabase-multitenant/issues/134) | MK: role ordering for custom roles, and a decision on equal peers (premise corrected) | open | P1 | rbac, security |
| [#135](https://github.com/supabase-multitenant/supabase-multitenant/issues/135) | MK: multi-factor authentication, and step-up for sensitive operations | open | P1 | auth, security |
| [#136](https://github.com/supabase-multitenant/supabase-multitenant/issues/136) | MK: short-lived single-use codes for one-off confirmations | open | P1 | auth, security |
| [#141](https://github.com/supabase-multitenant/supabase-multitenant/issues/141) | MK: database-level tests for the tenancy invariants | open | P1 | rbac, security, tech-debt |
| [#142](https://github.com/supabase-multitenant/supabase-multitenant/issues/142) | MK: surface the audit log in the UI | open | P1 | ux, admin, security |
| [#137](https://github.com/supabase-multitenant/supabase-multitenant/issues/137) | MK: invitation renewal and explicit revocation | open | P2 | rbac |
| [#138](https://github.com/supabase-multitenant/supabase-multitenant/issues/138) | MK: transactional email for invitations and password resets | open | P2 | auth, platform |
| [#139](https://github.com/supabase-multitenant/supabase-multitenant/issues/139) | MK: a system-wide admin area, gated more strictly than an organization role | open | P2 | ux, admin, platform |
| [#140](https://github.com/supabase-multitenant/supabase-multitenant/issues/140) | MK: plan-based entitlements and limits | open | P3 | idea, platform |
| [#143](https://github.com/supabase-multitenant/supabase-multitenant/issues/143) | MK: one account concept for personal and team tenancy | open | P3 | rbac, platform, deferred |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - MK: enforce authorization in the database, not only in application code (P1) — [#133](https://github.com/supabase-multitenant/supabase-multitenant/issues/133), open

**Knowing taken from the reference kit.** The strongest idea in its design: permission
checks live in the database and its row-level policies call them, so a request handler that forgets
to check cannot leak another tenant's rows — the database refuses the query.

**Acceptance**:

- The rule is expressed once, in the database, and the rows themselves refuse cross-organization reads.
- A test proves a query scoped to the wrong organization returns nothing — asserted against the
  database, not against application code.
- Our own policies, written from the requirement. No upstream SQL is read or ported while writing it.
- Route handlers keep their current behaviour: no user-visible change, identical error shape.

### US2 - MK: role ordering for custom roles, and a decision on equal peers (premise corrected) (P1) — [#134](https://github.com/supabase-multitenant/supabase-multitenant/issues/134), open

**Knowing taken from the reference kit.** Their roles carry a numeric level, and a single
generic rule answers *may this actor act on that member?*: the owner may · the owner may not be acted
on · otherwise compare levels.

**Acceptance**:

- A custom role carries a position that can be ordered against the built-in roles, including
  between them.
- One function answers "may this actor change/remove that member?", used by every member route.
- Verified refusals: acting on someone above you; acting on the owner; promoting yourself.
- Existing behaviour preserved: an admin still cannot grant `owner`.

### US3 - MK: multi-factor authentication, and step-up for sensitive operations (P1) — [#135](https://github.com/supabase-multitenant/supabase-multitenant/issues/135), open

**Knowing taken from the reference kit.** An account can enrol a second factor, and some
actions demand a stronger session than merely being signed in — their platform-admin check requires
both the role *and* a second-factor session.

**Acceptance**:

- Enrol and verify a second factor; recovery path documented.
- Sensitive operations reject a session that has not presented the second factor, with a clear error.
- The requirement is enforced server-side; hiding a button is not enforcement.

### US4 - MK: short-lived single-use codes for one-off confirmations (P1) — [#136](https://github.com/supabase-multitenant/supabase-multitenant/issues/136), open

intended" (e.g. confirm an email change, approve a project deletion that holds real data).

**Acceptance**:

- A code is bound to one purpose and cannot be redeemed for another.
- Single use: redeeming twice fails the second time.
- Expires automatically; expiry is short and configurable.
- Stored hashed, like our invitation tokens — never recoverable from the database.

### US5 - MK: database-level tests for the tenancy invariants (P1) — [#141](https://github.com/supabase-multitenant/supabase-multitenant/issues/141), open

**Knowing taken from the reference kit.** Their security properties are tested against the
database, not only through the application.

**Acceptance**:

- Tests that fail if a cross-organization read ever returns a row.
- Tests that fail if ownership can end up represented inconsistently (`Organization.ownerId` versus
  the membership role) — the pair that must move together.
- Runs in the normal test command; no manual database setup.

### US6 - MK: surface the audit log in the UI (P1) — [#142](https://github.com/supabase-multitenant/supabase-multitenant/issues/142), open

**Knowing taken from the reference kit.** An audit trail exists to be *read* by an
operator, not only written.

**Acceptance**:

- An organization's members with `audit:read` can view its recent activity, newest first.
- Entries show actor, action, target and time; no secret values leak into the view.
- Pagination or a bounded window, so a busy organization stays fast.

### US7 - MK: invitation renewal and explicit revocation (P2) — [#137](https://github.com/supabase-multitenant/supabase-multitenant/issues/137), open

**Knowing taken from the reference kit.** A pending invitation can be *renewed* (extended)
and deliberately *revoked*, beyond simply expiring.

**Acceptance**:

- Renew extends expiry on the existing invitation without invalidating the link already sent.
- Revoke invalidates a pending invitation immediately and is visible in the audit log.
- A renewed invitation still accepts exactly once.

### US8 - MK: transactional email for invitations and password resets (P2) — [#138](https://github.com/supabase-multitenant/supabase-multitenant/issues/138), open

**Knowing taken from the reference kit.** Invitations and resets are *delivered* by email,
not handed back to the caller.

**Acceptance**:

- A provider is configurable; with none configured, the API keeps its current behaviour so local
  development needs no mail server.
- Invitation and password-reset emails are sent to the intended address.
- Delivery failure is surfaced, not swallowed — an invitation that silently never arrives is worse
  than an error.

### US9 - MK: a system-wide admin area, gated more strictly than an organization role (P2) — [#139](https://github.com/supabase-multitenant/supabase-multitenant/issues/139), open

**Knowing taken from the reference kit.** A surface across *all* organizations, users and
projects, reachable only by a global role, ideally requiring a second factor.

**Acceptance**:

- Reachable only by a global operator role; an organization `owner` must not reach it.
- Read: organizations, members, projects, their status, and the audit trail.
- Write: only the operations we have decided are safe, each audited.
- Verified refusal: a normal account cannot load it, including by calling its API directly.

### US10 - MK: plan-based entitlements and limits (P3) — [#140](https://github.com/supabase-multitenant/supabase-multitenant/issues/140), open

**Knowing taken from the reference kit.** Plans determine what an account may do, not just
what it is billed.

**Acceptance**:

- Limits are expressed per plan: projects per organization, paused projects, and (later) storage.
- Exceeding a limit refuses the operation with a message naming the limit and the plan.
- The current limits are visible in the UI before the user hits them.
- One place defines the limits, enforced server-side.

### US11 - MK: one account concept for personal and team tenancy (P3) — [#143](https://github.com/supabase-multitenant/supabase-multitenant/issues/143), open

so it should follow the work that depends on clean ownership rather than lead it.

**Acceptance**:

- Every project belongs to exactly one organization; signing up creates a personal one.
- The org-less code paths and their special-case filtering are deleted, not merely unused.
- Deleting an organization can no longer produce an orphaned stack.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #133 (MK: enforce authorization in the database, not only in application code).
- **FR-002**: The system MUST satisfy the acceptance test of #134 (MK: role ordering for custom roles, and a decision on equal peers (premise corrected)).
- **FR-003**: The system MUST satisfy the acceptance test of #135 (MK: multi-factor authentication, and step-up for sensitive operations).
- **FR-004**: The system MUST satisfy the acceptance test of #136 (MK: short-lived single-use codes for one-off confirmations).
- **FR-005**: The system MUST satisfy the acceptance test of #141 (MK: database-level tests for the tenancy invariants).
- **FR-006**: The system MUST satisfy the acceptance test of #142 (MK: surface the audit log in the UI).
- **FR-007**: The system MUST satisfy the acceptance test of #137 (MK: invitation renewal and explicit revocation).
- **FR-008**: The system MUST satisfy the acceptance test of #138 (MK: transactional email for invitations and password resets).
- **FR-009**: The system MUST satisfy the acceptance test of #139 (MK: a system-wide admin area, gated more strictly than an organization role).
- **FR-010**: The system MUST satisfy the acceptance test of #140 (MK: plan-based entitlements and limits).
- **FR-011**: The system MUST satisfy the acceptance test of #143 (MK: one account concept for personal and team tenancy).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
