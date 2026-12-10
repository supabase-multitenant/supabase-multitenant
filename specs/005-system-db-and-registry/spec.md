# Feature Specification: System DB and registry

**Feature Directory**: `specs/005-system-db-and-registry`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: all issues open on GitHub; check against ADR-0002 and the current control plane before planning. 7 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **System DB & Registry**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

supabase-multitenant-system-main-db bootstrapped; registry synced.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#43](https://github.com/supabase-multitenant/supabase-multitenant/issues/43) | Generate + store system DB access credentials on first login | open | P1 | system-db, security |
| [#41](https://github.com/supabase-multitenant/supabase-multitenant/issues/41) | Design system DB schema: registry of managed DBs | open | P2 | system-db |
| [#42](https://github.com/supabase-multitenant/supabase-multitenant/issues/42) | First-init bootstrap: provision supabase-multitenant-system-main-db | open | P2 | system-db |
| [#44](https://github.com/supabase-multitenant/supabase-multitenant/issues/44) | Point control-plane Prisma at the system DB / mirror registry into it | open | P2 | system-db |
| [#45](https://github.com/supabase-multitenant/supabase-multitenant/issues/45) | Registry sync hooks on project create/delete/deploy | open | P2 | system-db |
| [#46](https://github.com/supabase-multitenant/supabase-multitenant/issues/46) | Admin overview API: list all DBs with health/size/owner/region | open | P2 | system-db, admin |
| [#47](https://github.com/supabase-multitenant/supabase-multitenant/issues/47) | Tests: bootstrap idempotency + registry sync | open | P2 | system-db |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Generate + store system DB access credentials on first login (P1) — [#43](https://github.com/supabase-multitenant/supabase-multitenant/issues/43), open

**Acceptance**:

- Credentials retrievable by owner; never logged.

### US2 - Design system DB schema: registry of managed DBs (P2) — [#41](https://github.com/supabase-multitenant/supabase-multitenant/issues/41), open

**Acceptance**:

- Migration + Prisma models committed; documented.

### US3 - First-init bootstrap: provision supabase-multitenant-system-main-db (P2) — [#42](https://github.com/supabase-multitenant/supabase-multitenant/issues/42), open

**Acceptance**:

- Idempotent (2nd run is a no-op); documented in the onboarding doc.

### US4 - Point control-plane Prisma at the system DB / mirror registry into it (P2) — [#44](https://github.com/supabase-multitenant/supabase-multitenant/issues/44), open

**Acceptance**:

- Registry visible inside the system DB; panel reads from it.

### US5 - Registry sync hooks on project create/delete/deploy (P2) — [#45](https://github.com/supabase-multitenant/supabase-multitenant/issues/45), open

**Acceptance**:

- Create -> row appears; delete -> row removed; deploy -> status/health updated.

### US6 - Admin overview API: list all DBs with health/size/owner/region (P2) — [#46](https://github.com/supabase-multitenant/supabase-multitenant/issues/46), open

**Acceptance**:

- `GET /api/admin/databases` returns the registry + live health; admin-only.

### US7 - Tests: bootstrap idempotency + registry sync (P2) — [#47](https://github.com/supabase-multitenant/supabase-multitenant/issues/47), open

**Acceptance**:

- Tests cover double-bootstrap and create/delete propagation.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #43 (Generate + store system DB access credentials on first login).
- **FR-002**: The system MUST satisfy the acceptance test of #41 (Design system DB schema: registry of managed DBs).
- **FR-003**: The system MUST satisfy the acceptance test of #42 (First-init bootstrap: provision supabase-multitenant-system-main-db).
- **FR-004**: The system MUST satisfy the acceptance test of #44 (Point control-plane Prisma at the system DB / mirror registry into it).
- **FR-005**: The system MUST satisfy the acceptance test of #45 (Registry sync hooks on project create/delete/deploy).
- **FR-006**: The system MUST satisfy the acceptance test of #46 (Admin overview API: list all DBs with health/size/owner/region).
- **FR-007**: The system MUST satisfy the acceptance test of #47 (Tests: bootstrap idempotency + registry sync).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
