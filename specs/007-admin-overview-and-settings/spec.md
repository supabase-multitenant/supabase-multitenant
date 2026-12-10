# Feature Specification: Admin overview and settings

**Feature Directory**: `specs/007-admin-overview-and-settings`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: `/admin` exists for the owner and system admin (per `docs/parity-gap.md`); the issues are still open. 3 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Admin Overview & Settings**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Admin page: all DBs, users, roles, system health, settings.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#59](https://github.com/supabase-multitenant/supabase-multitenant/issues/59) | Admin overview page (all DBs, users, roles, system health) | open | P2 | ux, admin |
| [#60](https://github.com/supabase-multitenant/supabase-multitenant/issues/60) | System settings page (panel domain, defaults for new projects) | open | P2 | admin |
| [#61](https://github.com/supabase-multitenant/supabase-multitenant/issues/61) | User management page (list users, roles, enable/disable) | open | P2 | ux, admin |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Admin overview page (all DBs, users, roles, system health) (P2) — [#59](https://github.com/supabase-multitenant/supabase-multitenant/issues/59), open

**Acceptance**:

- Admin sees every managed DB + user; non-admin gets 403.

### US2 - System settings page (panel domain, defaults for new projects) (P2) — [#60](https://github.com/supabase-multitenant/supabase-multitenant/issues/60), open

**Acceptance**:

- Panel domain + default region/security toggles editable and applied to new projects.

### US3 - User management page (list users, roles, enable/disable) (P2) — [#61](https://github.com/supabase-multitenant/supabase-multitenant/issues/61), open

**Acceptance**:

- Owner can disable a user; disabled users cannot sign in.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #59 (Admin overview page (all DBs, users, roles, system health)).
- **FR-002**: The system MUST satisfy the acceptance test of #60 (System settings page (panel domain, defaults for new projects)).
- **FR-003**: The system MUST satisfy the acceptance test of #61 (User management page (list users, roles, enable/disable)).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
