# Feature Specification: Shared Infrastructure Plane (ADR-0003)

**Tracking:** milestone 9 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/9> · epic #118

**Feature Directory**: `specs/010-shared-infrastructure-plane/`
**Created**: 2026-12-10
**Status**: In progress.
- Phase 0 (boundary invariant, #119) is closed.
- Phase 1 (one shared gateway, #120) runs in production. One Envoy serves all tenants with one listener per tenant, and since `0daee48` a broken tenant is skipped instead of blocking the rest. Its issue is still open.
- Phase 4 (on-demand services, #123) is largely built: slim compose at creation, service groups, the idle reaper, `enabledServices` at creation.
- Hibernate (#126) is built as pause/resume. Export/import (#127) is built.
- Phases 2, 3, 5 and 6 are open.
**Authority**: `.specify/memory/constitution.md` (I, II), ADR-0003, plan `docs/plans/2026-09-23-shared-infrastructure-plane.md`, `docs/reference/service-footprint.md`
**Input**: Milestone description: "stand the platform up once (gateway, pooler, dashboard, imgproxy) and make a new project add only a database plus the services bound to it." Issues #118–#127.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A new project costs a database, not a whole stack (Priority: P1)

Creating a project starts only `db`, `auth` and `rest` (plus the services asked for). Gateway, pooler, imgproxy and dashboard are shared (#118, #123).

**Why this priority**: measured at 1,616.8 MiB and 11 containers per idle project, 10 projects would need 15.8 GiB. This is the product's reason to exist.

**Independent Test**: create a project, then count its containers with `docker ps` (not a claim) and assert 3. Enable realtime and assert exactly +1. Disable it and the container stops with its data kept.

**Acceptance Scenarios**:

1. **Given** a new project with no optional services, **When** it's created, **Then** 2–3 containers run.
2. **Given** an **existing** project whose compose was slimmed, **When** storage is enabled, **Then** the service is added back to its compose and started. This is still open: `applyServiceGroups` can only start services already in the file.

---

### User Story 2 - One gateway routes every tenant, and one bad tenant can't take it down (Priority: P1) — in production

A request to `<slug>` API host reaches only that tenant's services. A tenant that fails to join the gateway network is logged and skipped. Every other tenant keeps routing (#120).

**Why this priority**: the shared gateway is a single point of failure by design. Its blast radius must be one tenant.

**Independent Test**: break one tenant's network deliberately, then run `POST /api/gateway/sync`. Every other tenant still answers, and the broken one appears in `skipped`.

**Acceptance Scenarios**:

1. **Given** tenant A's anon key, **When** it's sent to tenant B's host, **Then** it's rejected.
2. **Given** one tenant whose network join fails, **When** sync runs, **Then** the config is still written and reloaded for all the others.

---

### User Story 3 - One pooler and one imgproxy for the platform (Priority: P2)

Supavisor (multi-tenant by design, with its own metadata DB) and imgproxy are hoisted. Each tenant is registered in Supavisor at create time (#121).

**Independent Test**: connect through the shared pooler with tenant A's credentials and reach only A's database. B's credentials on A's tenant id fail.

---

### User Story 4 - Shared components fail safely and isolation is continuously tested (Priority: P1, before phase 3)

**Security consequence, found live (#165):** the gateway's own admin API was a TCP listener on every tenant network, so tenant code could read every tenant's keys (`/config_dump`) and stop the gateway for everyone (`/quitquitquit`). The bootstrap now gives the admin interface a unix socket only, mounted to the panel, and a regression test refuses any TCP admin address. The isolation suite must include this class of probe: shared-plane control surfaces must not be reachable from tenant networks.

Health checks, restart policies and a written blast radius and recovery procedure for each shared component. A tenant-isolation suite covers gateway routing, pooler credentials and Studio enumeration (#125).

**Why this priority**: phases 1–3 move isolation from *structural* to *maintained*. Without this, the shared plane is a liability (ADR-0003).

**Independent Test**: the isolation suite runs in `scripts/e2e-platform.py` and fails when a cross-tenant route is injected.

---

### User Story 5 - One Studio for all projects (Priority: P3, highest risk)

A single Studio serves every project, and opening one never exposes another (#122). Don't start before phases 1, 2 and 5 are verified on real projects. `supabase-studio-multi-head` is study-only, and no third-party code enters the repo.

---

### User Story 6 - Pause, resume, export, import (Priority: P2) — built

Pausing stops a tenant's containers and releases its route while keeping its data. Resuming brings it back quickly (#126). Backups can be downloaded and uploaded with checksum verification (#127).

**Independent Test**: pause, `docker ps` shows nothing, the host stops resolving; resume, and a fingerprint query returns the same rows.

---

### User Story 7 - Migrate the four legacy projects (Priority: P2, last)

`playgroundSB1`, `drill-restore-164259`, `supabaseMultitenantDemo1` and `project101_of_org202` move to the new layout, with `drill-restore-164259` rehearsed first. When this closes, the old layout is unsupported (#124).

---

### Edge Cases

- A gateway restart while a tenant is mid-request: retried by the client. A gateway restart must never drop config for healthy tenants.
- A tenant deleted during sync: skipped, not fatal.
- A legacy 11-container project still running its own gateway: coexists until phase 6.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A new project MUST provision only tenant-bound services plus those explicitly enabled.
- **FR-002**: Shared components MUST NOT route, pool or display across tenants. This is enforced by tests, not by convention.
- **FR-003**: Platform-wide sync MUST isolate per-tenant failures (constitution II).
- **FR-004**: Enabling a service on an existing project MUST add it to that project's compose if it's missing.
- **FR-005**: Each shared component MUST have a health check, a restart policy and a written recovery procedure.

### Key Entities

- **Shared plane**: gateway (Envoy, generated `cds.yaml`/`lds.yaml`), pooler, imgproxy, dashboard.
- **Tenant**: slug, gateway port, network, enabled service groups.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An idle project uses about 192 MiB and 2–3 containers (measured).
- **SC-002**: The isolation suite has 0 cross-tenant passes.
- **SC-003**: One broken tenant leaves 100% of the others routable.
- **SC-004**: The four legacy projects are migrated with matching data fingerprints.

## Assumptions

- Single node. Shared components are SPOFs, an accepted cost (ADR-0003) mitigated by US4.

## Notes

- Built: `src/lib/shared-plane.ts`, `slim-compose.ts`, `service-groups.ts`, `idle-reaper.ts`, `tenant-gateway*.ts`; `POST /api/gateway/sync`.
- Gateway reload is now file-watched, ordered and acknowledged (clusters before listeners, via the admin API): measured 218/218 HTTP 200 on a tenant API while a sync ran, against 128/139 failures before. The only restart left is the one-time bootstrap upgrade. See spec 011 US9 and the #153 follow-up commits.
