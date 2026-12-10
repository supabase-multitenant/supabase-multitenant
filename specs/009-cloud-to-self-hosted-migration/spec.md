# Feature Specification: Cloud to self-hosted migration and app hosting

**Feature Directory**: `specs/009-cloud-to-self-hosted-migration`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: in progress. The backup/restore migration mechanics were proven in a synthetic trial move on 2026-12 (`scripts/migration-dry-run.py`). No real project has been moved yet: that needs the owner's go-ahead. 14 open / 1 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Cloud to self-hosted migration & app hosting** plus #107. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Move real projects off Supabase Cloud onto our own infrastructure, then reuse the same pipeline to stand up the apps that have been waiting in line. First target: all0e.com (14 migrations, Postgres 17, avatars storage bucket, RLS, LiveKit webhooks).

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#90](https://github.com/supabase-multitenant/supabase-multitenant/issues/90) | Migration: export harness for a Supabase Cloud project (schema, data, roles, extensions) | open | P2 | migration |
| [#91](https://github.com/supabase-multitenant/supabase-multitenant/issues/91) | Migration: import a cloud dump into a self-hosted project (schema, data, roles, extensions) | open | P2 | migration |
| [#92](https://github.com/supabase-multitenant/supabase-multitenant/issues/92) | Migration: Auth (GoTrue) — users, identities, password hashes, providers, JWT secret | open | P2 | auth, migration |
| [#93](https://github.com/supabase-multitenant/supabase-multitenant/issues/93) | Migration: Storage — buckets, objects and storage RLS policies | open | P2 | migration |
| [#94](https://github.com/supabase-multitenant/supabase-multitenant/issues/94) | Migration: Edge Functions — source, secrets and deploy | open | P2 | migration |
| [#95](https://github.com/supabase-multitenant/supabase-multitenant/issues/95) | Migration: mint API keys + re-point clients (anon / service_role JWTs) | open | P2 | migration |
| [#96](https://github.com/supabase-multitenant/supabase-multitenant/issues/96) | Migration: Realtime parity (publications, replication, websocket URL) | open | P2 | migration |
| [#97](https://github.com/supabase-multitenant/supabase-multitenant/issues/97) | Migration: verification harness (row counts, RLS assertions, auth + storage checks) | open | P2 | migration |
| [#98](https://github.com/supabase-multitenant/supabase-multitenant/issues/98) | Migration: cutover runbook + rollback plan | open | P2 | docs, migration |
| [#99](https://github.com/supabase-multitenant/supabase-multitenant/issues/99) | All0e: end-to-end migration dry run of the All0e Supabase project | open | P2 | migration |
| [#100](https://github.com/supabase-multitenant/supabase-multitenant/issues/100) | All0e: client re-point + regression (web + Android APK) | open | P2 | migration |
| [#102](https://github.com/supabase-multitenant/supabase-multitenant/issues/102) | Platform: pin + upgrade path for the managed Supabase core images | open | P2 | platform |
| [#103](https://github.com/supabase-multitenant/supabase-multitenant/issues/103) | Platform: "host a new app" flow (stable domains, secrets, one-click deploy) | open | P2 | ux, platform |
| [#107](https://github.com/supabase-multitenant/supabase-multitenant/issues/107) | Backups: continuous WAL archiving for true point-in-time recovery | open | P2 | migration, platform |
| [#101](https://github.com/supabase-multitenant/supabase-multitenant/issues/101) | Platform: per-project backup + restore + point-in-time recovery | closed | P2 | platform |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Migration: export harness for a Supabase Cloud project (schema, data, roles, extensions) (P2) — [#90](https://github.com/supabase-multitenant/supabase-multitenant/issues/90), open

A repeatable, read-only-first export of everything a Supabase Cloud project carries, so a
migration is a reviewed artifact and not a one-off shell session.

**Acceptance**:

- Harness runs against All0e's cloud project and produces a manifest whose row counts match
  the source.

### US2 - Migration: import a cloud dump into a self-hosted project (schema, data, roles, extensions) (P2) — [#91](https://github.com/supabase-multitenant/supabase-multitenant/issues/91), open

Restore an export bundle into a project provisioned by supabase-multitenant.

**Acceptance**:

- Restored project serves the same schema; row counts match the manifest.

### US3 - Migration: Auth (GoTrue) — users, identities, password hashes, providers, JWT secret (P2) — [#92](https://github.com/supabase-multitenant/supabase-multitenant/issues/92), open

Existing users must be able to sign in to the self-hosted stack with their current credentials.

**Acceptance**:

- A migrated user signs in against the self-hosted endpoint with their original password.

### US4 - Migration: Storage — buckets, objects and storage RLS policies (P2) — [#93](https://github.com/supabase-multitenant/supabase-multitenant/issues/93), open

Files keep working after the move.

**Acceptance**:

- Object count + checksums match; a signed URL for a migrated avatar returns the same bytes.

### US5 - Migration: Edge Functions — source, secrets and deploy (P2) — [#94](https://github.com/supabase-multitenant/supabase-multitenant/issues/94), open

Serverless functions keep serving from the self-hosted stack.

**Acceptance**:

- Each function responds identically to the cloud deployment for a fixture request.

### US6 - Migration: mint API keys + re-point clients (anon / service_role JWTs) (P2) — [#95](https://github.com/supabase-multitenant/supabase-multitenant/issues/95), open

Apps talk to the new endpoint.

**Acceptance**:

- A client using the new keys performs an authenticated query and an RLS-guarded read.

### US7 - Migration: Realtime parity (publications, replication, websocket URL) (P2) — [#96](https://github.com/supabase-multitenant/supabase-multitenant/issues/96), open

Live subscriptions keep working (All0e uses rooms/presence).

**Acceptance**:

- A subscribed client receives an insert/update on a migrated table.

### US8 - Migration: verification harness (row counts, RLS assertions, auth + storage checks) (P2) — [#97](https://github.com/supabase-multitenant/supabase-multitenant/issues/97), open

Prove the migration succeeded instead of assuming it.

**Acceptance**:

- The harness fails loudly on a deliberately broken migration.

### US9 - Migration: cutover runbook + rollback plan (P2) — [#98](https://github.com/supabase-multitenant/supabase-multitenant/issues/98), open

A migration you can execute at a chosen hour, and undo.

**Acceptance**:

- A dry run executes the runbook end-to-end and the rollback is exercised at least once.

### US10 - All0e: end-to-end migration dry run of the All0e Supabase project (P2) — [#99](https://github.com/supabase-multitenant/supabase-multitenant/issues/99), open

**Acceptance**:

- Scratch project passes the verification harness; report reviewed before any cutover.

### US11 - All0e: client re-point + regression (web + Android APK) (P2) — [#100](https://github.com/supabase-multitenant/supabase-multitenant/issues/100), open

The live apps run against the self-hosted backend.

**Acceptance**:

- Documented regression pass with evidence on both web and the physical device.

### US12 - Platform: pin + upgrade path for the managed Supabase core images (P2) — [#102](https://github.com/supabase-multitenant/supabase-multitenant/issues/102), open

Version drift across projects must be visible and intentional.

**Acceptance**:

- Admin overview lists core version per project; upgrade doc exists and is exercised.

### US13 - Platform: "host a new app" flow (stable domains, secrets, one-click deploy) (P2) — [#103](https://github.com/supabase-multitenant/supabase-multitenant/issues/103), open

Make standing up one of the apps waiting in line a 10-minute job.

**Acceptance**:

- A brand-new app is deployed, reachable on its own domain, and talking to its project's
  Postgres/Auth end to end.

### US14 - Backups: continuous WAL archiving for true point-in-time recovery (P2) — [#107](https://github.com/supabase-multitenant/supabase-multitenant/issues/107), open

Split out of #101, which shipped scheduled **logical** backups with retention.

**Acceptance**:

- Kill a project's data, restore to a timestamp *between* two basebackups, verify the data.

### US15 - Platform: per-project backup + restore + point-in-time recovery (P2) — [#101](https://github.com/supabase-multitenant/supabase-multitenant/issues/101), done (closed)

Self-hosting means owning the durability story — this is a prerequisite for hosting anything
we care about.

**Acceptance**:

- Restore a project from backup into a fresh project and verify with the harness.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #90 (Migration: export harness for a Supabase Cloud project (schema, data, roles, extensions)).
- **FR-002**: The system MUST satisfy the acceptance test of #91 (Migration: import a cloud dump into a self-hosted project (schema, data, roles, extensions)).
- **FR-003**: The system MUST satisfy the acceptance test of #92 (Migration: Auth (GoTrue) — users, identities, password hashes, providers, JWT secret).
- **FR-004**: The system MUST satisfy the acceptance test of #93 (Migration: Storage — buckets, objects and storage RLS policies).
- **FR-005**: The system MUST satisfy the acceptance test of #94 (Migration: Edge Functions — source, secrets and deploy).
- **FR-006**: The system MUST satisfy the acceptance test of #95 (Migration: mint API keys + re-point clients (anon / service_role JWTs)).
- **FR-007**: The system MUST satisfy the acceptance test of #96 (Migration: Realtime parity (publications, replication, websocket URL)).
- **FR-008**: The system MUST satisfy the acceptance test of #97 (Migration: verification harness (row counts, RLS assertions, auth + storage checks)).
- **FR-009**: The system MUST satisfy the acceptance test of #98 (Migration: cutover runbook + rollback plan).
- **FR-010**: The system MUST satisfy the acceptance test of #99 (All0e: end-to-end migration dry run of the All0e Supabase project).
- **FR-011**: The system MUST satisfy the acceptance test of #100 (All0e: client re-point + regression (web + Android APK)).
- **FR-012**: The system MUST satisfy the acceptance test of #102 (Platform: pin + upgrade path for the managed Supabase core images).
- **FR-013**: The system MUST satisfy the acceptance test of #103 (Platform: "host a new app" flow (stable domains, secrets, one-click deploy)).
- **FR-014**: The system MUST satisfy the acceptance test of #107 (Backups: continuous WAL archiving for true point-in-time recovery).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
