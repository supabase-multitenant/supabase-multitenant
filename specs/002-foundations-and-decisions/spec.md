# Feature Specification: Foundations and decisions

**Feature Directory**: `specs/002-foundations-and-decisions`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: the ADRs exist (`docs/adr/0001`–`0003`); the GitHub issues were never closed. Run `/speckit-converge` before treating any story as open work. 4 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Foundations & Decisions**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

ADRs and an Auth.js v5 spike proven on this stack.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#21](https://github.com/supabase-multitenant/supabase-multitenant/issues/21) | Spike: Auth.js v5 on Next 15.5 + React 19 + Prisma 6 (credentials + GitHub) | open | P2 | auth |
| [#68](https://github.com/supabase-multitenant/supabase-multitenant/issues/68) | ADR-0001: adopt Auth.js v5 + Prisma adapter (replace bespoke session auth) | open | P2 | auth, docs |
| [#69](https://github.com/supabase-multitenant/supabase-multitenant/issues/69) | ADR-0002: system DB topology — control plane vs provisioned supabase-multitenant-system-main-db | open | P2 | system-db, docs |
| [#70](https://github.com/supabase-multitenant/supabase-multitenant/issues/70) | Project conventions: labels, milestones, branch naming, CHANGELOG, PR template | open | P2 | docs |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Spike: Auth.js v5 on Next 15.5 + React 19 + Prisma 6 (credentials + GitHub) (P2) — [#21](https://github.com/supabase-multitenant/supabase-multitenant/issues/21), open

Prove Auth.js v5 works in this exact stack before committing M1.

**Acceptance**:

- Login/logout works locally; session readable server-side; no React 19/Next 15 breakage.
- Findings appended here.

### US2 - ADR-0001: adopt Auth.js v5 + Prisma adapter (replace bespoke session auth) (P2) — [#68](https://github.com/supabase-multitenant/supabase-multitenant/issues/68), open

The panel uses a bespoke session system (`src/lib/auth.ts`, `sessions` table). We need full auth via Auth.js.

**Acceptance**:

- ADR committed under `docs/adr/0001-authjs.md`.

### US3 - ADR-0002: system DB topology — control plane vs provisioned supabase-multitenant-system-main-db (P2) — [#69](https://github.com/supabase-multitenant/supabase-multitenant/issues/69), open

On first init we must create a system DB `supabase-multitenant-system-main-db` that holds ADMIN/settings/users and an index of every managed DB.

**Acceptance**:

- ADR committed under `docs/adr/0002-system-db.md`; owner sign-off noted.

### US4 - Project conventions: labels, milestones, branch naming, CHANGELOG, PR template (P2) — [#70](https://github.com/supabase-multitenant/supabase-multitenant/issues/70), open

Set up repo conventions: labels + milestones (done via backlog), branch naming `feat/|fix/|chore/`, a CHANGELOG, and a PR template with the verification checklist.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #21 (Spike: Auth.js v5 on Next 15.5 + React 19 + Prisma 6 (credentials + GitHub)).
- **FR-002**: The system MUST satisfy the acceptance test of #68 (ADR-0001: adopt Auth.js v5 + Prisma adapter (replace bespoke session auth)).
- **FR-003**: The system MUST satisfy the acceptance test of #69 (ADR-0002: system DB topology — control plane vs provisioned supabase-multitenant-system-main-db).
- **FR-004**: The system MUST satisfy the acceptance test of #70 (Project conventions: labels, milestones, branch naming, CHANGELOG, PR template).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
