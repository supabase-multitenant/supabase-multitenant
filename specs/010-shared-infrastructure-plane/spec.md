# Feature Specification: Shared infrastructure plane (ADR-0003)

**Feature Directory**: `specs/010-shared-infrastructure-plane`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: Phase 0 is done; the shared gateway runs in production. Phases 1–6 are open. Plan: `docs/plans/2026-09-23-shared-infrastructure-plane.md`. 9 open / 1 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Shared infrastructure plane**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Implements ADR-0003: stand the platform up once (gateway, pooler, dashboard, imgproxy) and make a new project add only a database plus the services that cannot multiplex. This is the product's stated purpose and now the critical path.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#127](https://github.com/supabase-multitenant/supabase-multitenant/issues/127) | Feature: backup export (download artifact) + import (upload artifact) — the missing half of backup/restore | open | P1 | enhancement, security, platform |
| [#118](https://github.com/supabase-multitenant/supabase-multitenant/issues/118) | Platform: shared infrastructure plane — one gateway/pooler/dashboard, per-tenant databases (ADR-0003) | open | P2 | migration, platform |
| [#120](https://github.com/supabase-multitenant/supabase-multitenant/issues/120) | Phase 1 — hoist the API gateway into one shared gateway | open | P2 | platform |
| [#121](https://github.com/supabase-multitenant/supabase-multitenant/issues/121) | Phase 2 — hoist the Supavisor pooler and imgproxy | open | P2 | platform |
| [#122](https://github.com/supabase-multitenant/supabase-multitenant/issues/122) | Phase 3 — one Studio for all projects (highest isolation risk) | open | P2 | platform |
| [#123](https://github.com/supabase-multitenant/supabase-multitenant/issues/123) | Phase 4 — provision data-plane services on demand | open | P2 | platform |
| [#124](https://github.com/supabase-multitenant/supabase-multitenant/issues/124) | Phase 6 — migrate the existing four projects | open | P2 | platform |
| [#125](https://github.com/supabase-multitenant/supabase-multitenant/issues/125) | Phase 5 — single points of failure + tenant-isolation suite | open | P2 | platform |
| [#126](https://github.com/supabase-multitenant/supabase-multitenant/issues/126) | Feature: hibernate / pause a project (like Supabase Cloud), restore quickly | open | P2 | enhancement, ux, platform |
| [#119](https://github.com/supabase-multitenant/supabase-multitenant/issues/119) | Phase 0 — shared-plane boundary as a tested invariant | closed | P2 | platform |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Feature: backup export (download artifact) + import (upload artifact) — the missing half of backup/restore (P1) — [#127](https://github.com/supabase-multitenant/supabase-multitenant/issues/127), open

Requested by the owner, to match **supabase.com Cloud**: easy **export / download** of a backup
artifact, and easy **import** of an artifact back into a project. Fast experimentation needs both —
take a snapshot, pull it down, push it back somewhere else.

**Acceptance**:

- A backup created in the panel downloads as a file whose `sha256` matches the stored value.
- That same file re-imports into a *different* project and restores successfully.
- A corrupted upload is **rejected** on sha256 mismatch, not restored.
- A user without backup permission can neither download nor import.

### US2 - Platform: shared infrastructure plane — one gateway/pooler/dashboard, per-tenant databases (ADR-0003) (P2) — [#118](https://github.com/supabase-multitenant/supabase-multitenant/issues/118), open

This is the reason the product exists: reproduce the **Supabase Cloud** model on our own hardware —
the platform stands up **once**, and each new project adds **only a database plus the services that
must be bound to it**.

The inherited fork design copies the *entire* stack per project. Measured on one idle project
(11 containers, **1,616.8 MiB**):

```
studio 278.9 · realtime 257.6 · pooler 253.9 · storage 180.2 · db 152.4
meta   111.9 · functions 103.5 · imgproxy 93.8 · api-gw 93.8 · rest 51.1 · auth 39.7
```

At idle: 10 projects → **15.8 GiB / 110 containers**; 50 projects → **78.9 GiB / 550 containers**.

**Acceptance**:

- The invariant test is green, and it demonstrably failed against the pre-change compose.
- Idle RAM per project measured before/after, on the same project count — a number, not a claim.
- Every phase ships a tenant-isolation assertion; a phase without one is not finished.
- No mixed estate: all projects on the new layout when this epic closes.

### US3 - Phase 1 — hoist the API gateway into one shared gateway (P2) — [#120](https://github.com/supabase-multitenant/supabase-multitenant/issues/120), open

Take `api-gw` (envoy) out of every project stack and serve all projects from **one** gateway.
First phase with a live cutover, so it is rehearsed before it touches anything real.

**Acceptance**:

- Two projects reachable through the single gateway on their own hostnames.
- Removing one project's route file 404s **only** that project.
- `docker stats` shows one `api-gw` total, not one per project.
- Tenant-isolation assertion: project A's host cannot reach project B's services.
- Rehearsed on `drill-restore-164259` before any other project.

### US4 - Phase 2 — hoist the Supavisor pooler and imgproxy (P2) — [#121](https://github.com/supabase-multitenant/supabase-multitenant/issues/121), open

One Supavisor and one imgproxy for the whole platform instead of one of each per project.

**Acceptance**:

- `select` through the shared pooler reaches two different tenant databases with different
  credentials.
- Cross-tenant access through the pooler is **refused** — tested, not assumed.
- One `supavisor` and one `imgproxy` total in `docker ps`.
- RAM delta measured on the same project count, reported as a number.

### US5 - Phase 3 — one Studio for all projects (highest isolation risk) (P2) — [#122](https://github.com/supabase-multitenant/supabase-multitenant/issues/122), open

One Studio serving every project, replacing one Studio per project (278.9 MiB each).

**Acceptance**:

A signed-in panel user with access to project A cannot enumerate or open project B through Studio,
verified **by request**, not by reading the UI.

### US6 - Phase 4 — provision data-plane services on demand (P2) — [#123](https://github.com/supabase-multitenant/supabase-multitenant/issues/123), open

Stop running services a project does not use. A project that uses only Postgres and Auth should be
~192 MiB / 2–3 containers, not 1,616.8 MiB / 11.

**Acceptance**:

- A freshly created project runs 2–3 containers (`docker ps` count, not a claim).
- Enabling realtime adds exactly one container and no others.
- Disabling stops it without deleting data.

### US7 - Phase 6 — migrate the existing four projects (P2) — [#124](https://github.com/supabase-multitenant/supabase-multitenant/issues/124), open

Migrate the four projects currently running the 11-container layout:
`playgroundSB1`, `drill-restore-164259`, `supabaseMultitenantDemo1`, `project101_of_org202`.

**Acceptance**:

- All four projects reachable, with data intact (fingerprint check, not a health ping).
- No mixed estate: the old and new layouts are not both considered supported when this closes.
- The rollback path is written down and has been walked once.

### US8 - Phase 5 — single points of failure + tenant-isolation suite (P2) — [#125](https://github.com/supabase-multitenant/supabase-multitenant/issues/125), open

Phases 1–3 turn the shared components into **single points of failure** and move isolation from
*structural* to *maintained*. Both are accepted costs recorded in ADR-0003. This is the phase that
pays them down, and it is not optional polish — without it the shared plane is a liability.

**Acceptance**:

- Stopping the shared gateway degrades predictably, and the failure mode is documented **before**
  it happens in production.
- The isolation suite fails when a route is deliberately misconfigured to leak across tenants —
  proven by introducing one, not asserted.
- Every shared component has a restart path that does not require a panel rebuild.

### US9 - Feature: hibernate / pause a project (like Supabase Cloud), restore quickly (P2) — [#126](https://github.com/supabase-multitenant/supabase-multitenant/issues/126), open

Resource efficiency is the product's stated purpose (ADR-0003). A paused project that still runs 11
containers is the same waste from a different angle — and on self-hosted hardware the saving is
direct and observable, unlike a cloud bill.

It also unlocks cheap experimentation: spin a project up, park it, bring it back, without leaving a
trail of running stacks.

**Acceptance**:

- A paused project runs **zero** containers (`docker ps` count, not a claim) and its host returns a
  clear "paused" response rather than another tenant's data.
- Restore returns the project with data intact and its own host serving again.
- The paused state survives a panel redeploy.
- Isolation test: a paused tenant's host never resolves to a different tenant's services.

### US10 - Phase 0 — shared-plane boundary as a tested invariant (P2) — [#119](https://github.com/supabase-multitenant/supabase-multitenant/issues/119), done (closed)

Phase 0 of the [ADR-0003](../blob/main/docs/adr/0003-shared-infrastructure-plane.md) plan.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #127 (Feature: backup export (download artifact) + import (upload artifact) — the missing half of backup/restore).
- **FR-002**: The system MUST satisfy the acceptance test of #118 (Platform: shared infrastructure plane — one gateway/pooler/dashboard, per-tenant databases (ADR-0003)).
- **FR-003**: The system MUST satisfy the acceptance test of #120 (Phase 1 — hoist the API gateway into one shared gateway).
- **FR-004**: The system MUST satisfy the acceptance test of #121 (Phase 2 — hoist the Supavisor pooler and imgproxy).
- **FR-005**: The system MUST satisfy the acceptance test of #122 (Phase 3 — one Studio for all projects (highest isolation risk)).
- **FR-006**: The system MUST satisfy the acceptance test of #123 (Phase 4 — provision data-plane services on demand).
- **FR-007**: The system MUST satisfy the acceptance test of #124 (Phase 6 — migrate the existing four projects).
- **FR-008**: The system MUST satisfy the acceptance test of #125 (Phase 5 — single points of failure + tenant-isolation suite).
- **FR-009**: The system MUST satisfy the acceptance test of #126 (Feature: hibernate / pause a project (like Supabase Cloud), restore quickly).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
