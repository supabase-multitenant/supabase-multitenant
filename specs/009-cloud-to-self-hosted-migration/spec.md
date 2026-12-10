# Feature Specification: Cloud to Self-Hosted Migration & App Hosting

**Tracking:** milestone 8 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/8>

**Feature Directory**: `specs/009-cloud-to-self-hosted-migration/`
**Created**: 2026-12-10
**Status**: In progress. Backup and restore are the migration primitive (#101, closed), and export/import exists (#127). A **synthetic trial move** (`scripts/migration-dry-run.py`, 2026-12) proved that password hashes, RLS, SECURITY DEFINER functions, row counts and checksums survive project → export → import → restore. No real project has moved. The real move waits on the owner (decision: "trial move first").
**Authority**: `.specify/memory/constitution.md` (IV. data safety), `docs/backups.md`, spec 011 (#150), spec 010
**Input**: Milestone description: "Move real projects off Supabase Cloud onto our own infrastructure, then reuse the same pipeline to stand up the apps that are waiting." Issues #90–#103, #107.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A cloud project's data, roles and end users arrive intact (Priority: P1)

An operator exports a Supabase Cloud project (schema, data, roles, extensions, `auth`, `storage` metadata) and imports it into a fresh self-hosted project. Every table's row count matches, and every migrated end user signs in with their original password (#90, #91, #92).

**Why this priority**: it's the reason the milestone exists. A move that loses users is not a move.

**Independent Test**: `scripts/migration-dry-run.py` already does this on synthetic data across two scratch projects. The next step is the same run against a read-only export of the All0e cloud project into a scratch project (#99).

**Acceptance Scenarios**:

1. **Given** an export bundle (`manifest.json` + dump), **When** it's imported, **Then** per-table row counts equal the manifest.
2. **Given** a migrated user, **When** they sign in against the self-hosted `/auth/v1/token` with their original password, **Then** they get a session, and refresh works.
3. **Given** RLS policies and SECURITY DEFINER functions in `public`, **When** they're restored, **Then** they behave identically for `anon` and `authenticated`. Restore must never strip `public`'s own grants (fixed in `855c21c`).
4. **Given** an extension missing in the self-hosted image, **When** import starts, **Then** it fails before writing anything and names the extension.

---

### User Story 2 - Files, functions and realtime keep working after the move (Priority: P1)

Storage buckets, objects and storage policies (#93), Edge Functions with their secrets (#94), and realtime publications (#96) behave as they did on Cloud.

**Why this priority**: All0e uses avatars (storage), rooms and presence (realtime), and webhooks. Missing any of these breaks the app.

**Independent Test**: after import, a signed URL for a migrated avatar returns the same bytes. A function answers a fixture request identically. A subscribed client receives an insert on a migrated table.

**Acceptance Scenarios**:

1. **Given** migrated buckets, **When** objects are listed, **Then** counts and checksums match the source. This depends on #163 (spec 001) being fixed.
2. **Given** a migrated function, **When** it's invoked with a user JWT, **Then** `auth.uid()` resolves inside it.
3. **Given** `supabase_realtime` publication membership, **When** a row changes, **Then** subscribers receive it.

---

### User Story 3 - The migration proves itself or fails loudly (Priority: P1)

A verification harness compares row counts, sequences, extensions and policy counts. It runs RLS allow/deny assertions with `anon` and `authenticated`, plus auth and storage checks, and emits a pass/fail report (#97).

**Why this priority**: constitution III. "Looks fine" is not evidence.

**Independent Test**: run the harness against a deliberately broken import (a dropped policy). It fails and names the policy.

---

### User Story 4 - Cutover can be executed at a chosen hour, and undone (Priority: P1)

A runbook covers the freeze window, final delta sync, endpoint swap, client config rollout, smoke tests, and a **rehearsed** rollback that keeps the Cloud project authoritative until verification passes (#98). Clients get new keys or URLs (#95). Then All0e is moved for real: dry run (#99), client re-point and regression on web and Android (#100).

**Why this priority**: real users. Rollback must be exercised before the real cutover.

**Independent Test**: execute the runbook against a scratch target including the rollback, and record timings.

**Acceptance Scenarios**:

1. **Given** the cloud project is still authoritative, **When** verification fails, **Then** rollback is reverting the client config, and the cloud remains intact.
2. **Given** the owner's go-ahead, **When** All0e cuts over, **Then** the web app and the signed Android APK pass the regression list (sign-in, rooms, avatars, notifications, LiveKit webhooks, admin audit).

---

### User Story 5 - Durability and version drift are owned (Priority: P2)

Continuous WAL archiving gives true point-in-time recovery (#107). The core image version per project is visible, with a documented upgrade path (#102).

**Independent Test**: destroy a project's data and restore to a timestamp between two writes. The first write is present and the second is not.

---

### User Story 6 - Standing up a new app takes ten minutes (Priority: P3)

A new app gets a stable domain, injected secrets, and a generated `.env` with its project's keys, deployed through the existing edge (#103).

---

### Edge Cases

- A source on a different Postgres major than the target image: refused, or handled with `pg_dump` matching the source version.
- Cloud-only roles or extensions (for example `supabase_admin` ownership): mapped, never replayed as DDL over platform-managed schemas (`backup-restore-list.ts`).
- Users who signed up on Cloud during the freeze window: caught by the final delta sync.
- JWT secret strategy: reuse the Cloud secret (clients only change the URL) or mint new keys (clients change keys too). Choose per app and document it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Export MUST be read-only against the source and produce a reviewed bundle with a row-count manifest.
- **FR-002**: Import MUST replay `auth.users`, `auth.identities`, `storage.buckets` and `storage.objects` data, and MUST NOT replay platform-managed DDL.
- **FR-003**: Import MUST verify extensions before writing.
- **FR-004**: Every migration MUST pass the verification harness before cutover.
- **FR-005**: Rollback MUST be rehearsed at least once before a real cutover.
- **FR-006**: A real migration MUST NOT start without the owner's direct go-ahead.

### Key Entities

- **ExportBundle**: manifest (tables, row counts, extensions, roles, buckets, functions) + database dump + storage archive.
- **VerificationReport**: per-check pass/fail, attached to a migration run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of row counts match after import.
- **SC-002**: A sample of migrated users signs in with their original passwords.
- **SC-003**: The harness fails on every deliberately injected defect.
- **SC-004**: All0e runs on self-hosted infrastructure with a documented regression pass, and Cloud is kept until sign-off.

## Assumptions

- All0e (Postgres 17, 14 migrations) is the first real target, and webboxes.ai is second.
- The trial move ran on synthetic data only. No real data has been touched.

## Notes

- Built: `src/lib/backup.ts` (multi-schema dump, kind-dispatched restore, storage import and restore), `backup-restore-list.ts` (filtered `pg_restore`), checksum-verified download and import, `scripts/migration-dry-run.py`.
- Blocking: #163 (storage upload) for US2.
