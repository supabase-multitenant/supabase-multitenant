# Feature Specification: System DB & Registry

**Tracking:** milestone 4 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/4>

**Feature Directory**: `specs/005-system-db-and-registry/`
**Created**: 2026-12-10
**Status**: Blocked on a decision. ADR-0002 is *Proposed* and needs the owner's sign-off (#69). There is no `managed_databases` registry in `prisma/schema.prisma` yet. The `projects` table plays that role today. All 7 issues are open.
**Authority**: `.specify/memory/constitution.md`, ADR-0002 (`docs/adr/0002-system-db.md`)
**Input**: Milestone description: "supabase-multitenant-system-main-db bootstrapped; registry synced." Issues #41–#47.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One authoritative registry of every managed database (Priority: P1)

An operator can see every database the platform manages in one place: slug, owner, status, ports, key references, size and health. That list is guaranteed to match reality (#41, #45).

**Why this priority**: the ghost-project defect (#161) is exactly a registry that drifted from the data plane. A registry that drifts is worse than none.

**Independent Test**: create a project and its row appears. Delete it and the row goes. Deploy it and its status and health update. Assert after each step.

**Acceptance Scenarios**:

1. **Given** the registry schema, **When** a project is created through any path (panel, platform API), **Then** a registry row exists before the API responds.
2. **Given** a project is deleted, **When** deletion completes, **Then** its row is removed, or marked deleted with its backups kept.
3. **Given** a deploy or restart, **When** it finishes, **Then** status and health are refreshed.

---

### User Story 2 - The system DB bootstraps itself, idempotently (Priority: P2)

On the first init or first login, the platform provisions or brands `supabase-multitenant-system-main-db` and generates its credentials. These are stored with mode 600 and shown only to the owner. A second run does nothing (#42, #43).

**Why this priority**: needed for a clean one-click install (spec 008). The running deployment already works without it.

**Independent Test**: run the bootstrap twice against a fresh install. The second run makes no changes, and the credentials file has mode `600`.

**Acceptance Scenarios**:

1. **Given** a fresh install, **When** the owner first logs in, **Then** the system DB exists and its credentials are retrievable by the owner only and never logged.
2. **Given** the bootstrap has already run, **When** it runs again, **Then** it's a no-op.

---

### User Story 3 - The control plane reads the registry (Priority: P2)

Following ADR-0002, the panel's Prisma either *is* the system DB (option A) or mirrors the registry into it (option C), and the admin overview reads from it (#44, #46).

**Why this priority**: it depends on the ADR decision.

**Independent Test**: `GET /api/admin/databases`, restricted to admins, returns the registry plus live health. A non-admin gets 403.

---

### User Story 4 - Bootstrap and sync are tested (Priority: P2)

Tests cover double-bootstrap and create/delete propagation (#47).

---

### Edge Cases

- A project created out-of-band on the host: the reconciler (spec 001, US1) flags it, and it is never silently adopted.
- A registry row whose containers were removed by hand: marked missing, not active.
- A bootstrap that fails halfway: the re-run resumes, with no duplicate credentials.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The platform MUST keep a single registry of managed databases, updated synchronously on create, delete and deploy.
- **FR-002**: System DB credentials MUST be generated once, stored with mode 600, and never logged.
- **FR-003**: Bootstrap MUST be idempotent.
- **FR-004**: The admin databases API MUST be restricted to system admins.

### Key Entities

- **ManagedDatabase** (registry row): slug, name, owner organization, status, ports, key references, created/updated, size, health.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The registry and `docker ps` agree for 100% of projects, checked by a test.
- **SC-002**: The second bootstrap run is a no-op, checked by a test.

## Assumptions

- ADR-0002's proposal is to start with A and add C when live health is needed. Not confirmed.

## Notes

- Decision needed from the owner: accept ADR-0002 (A, or A then C). Until then, this spec can't be planned.
- Overlap: spec 001 US1 (reconciliation) and spec 007 (admin overview) both consume this registry.
