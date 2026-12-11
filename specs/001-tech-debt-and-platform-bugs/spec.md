# Feature Specification: Technical Debt, Platform Bugs & Stability

**Tracking:** issues without a milestone labelled `bug` / `tech-debt` — board <https://github.com/orgs/supabase-multitenant/projects/1>

**Feature Directory**: `specs/001-tech-debt-and-platform-bugs/`
**Created**: 2026-12-10
**Status**: Active (standing ledger, ongoing and cyclic)
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/TESTING.md`
**Input**: Open `bug` and `tech-debt` issues with no milestone (#66, #74, #75, #78, #106, #108, #161, #163), plus defects found during the 2026-12 trial-move rehearsal.

## Objective

Supabase Multitenant needs **one named home for every technical debt item, platform bug and stability fix** that belongs to no feature milestone. Until now these lived only in GitHub issues and commit messages. Some were fixed under the wrong issue number, and some were fixed without an issue at all. This ledger is that home.

It is a **cyclic ledger**. New items are appended to `tasks.md` as they are found and closed here when their acceptance proof passes. A task is done only when the proof passes on the **deployed** system, not when the code merges.

## Who benefits and why

- **The operator** gets a platform that deploys, routes and backs up predictably: no silent deploy failures and no ghost projects.
- **Maintainers and agents** get one place to find known defects instead of re-discovering them.
- **Tenants** get the isolation guarantee in the constitution (one tenant's failure never takes down the others) enforced, not just stated.

## User Scenarios

### User Story 1 — The control plane tells the truth about every project (P1)

An operator opens the panel and every project's status matches what is actually running. There are no "active" projects without containers, and no permanently unhealthy service caused by a schema that was never created.

**Why P1:** ghost rows (#161) make every backup pass log failures hourly, and a status that lies hides real outages.

**Independent Test:** list projects via `GET /api/platform/projects`, compare each to `docker ps` and to the tenant database's schemas, and assert zero disagreements.

**Acceptance Scenarios:**
1. **Given** a project row with no containers and no database, **When** the reconciler runs, **Then** the project is marked as missing or removed, and backups skip it without logging an error.
2. **Given** a project whose PostgREST exposes a schema the database lacks, **When** the project is created or reconciled, **Then** the exposed schemas match the services actually enabled.
3. **Given** a ghost row that owns real data, **When** deletion is proposed, **Then** a verified backup exists first, and deletion waits for the owner's direct approval (constitution IV).

---

### User Story 2 — Storage uploads work on every project with storage enabled (P1)

A developer enables storage, creates a bucket and uploads a file through the project API with the anon or service key. The object is stored and can be downloaded.

**Why P1:** every upload currently fails with `InvalidKey ... must be a relative path` (#163), so storage parity (spec 011) and storage migration (spec 009) can't be verified end to end.

**Independent Test:** create a scratch project with `enabledServices: ["storage"]`, create a bucket, `POST /storage/v1/object/<bucket>/a.txt`, then `GET` it back and compare the bytes.

**Acceptance Scenarios:**
1. **Given** a project with storage enabled, **When** an object is uploaded, **Then** the response is 200 and the object lands under the tenant's storage volume.
2. **Given** an uploaded object in a public bucket, **When** it is fetched via the public URL, **Then** the bytes match.

---

### User Story 3 — Deploys never fail silently and never look like outages (P1)

A push to the panel's repo either deploys or visibly fails. A successful deploy does not leave the panel answering 503 for minutes.

**Why P1:** the Coolify manual webhook returns 200 even when it never queues a build (#106), and Traefik's re-discovery leaves the panel unreachable for 3–4 minutes after every deploy (#108).

**Independent Test:** push a no-op commit and assert a build is queued, or an alert fires. Redeploy the panel and poll `/api/health` every second, asserting no 503 window over 10 seconds.

**Acceptance Scenarios:**
1. **Given** a webhook with no or wrong secret, **When** the git host calls it, **Then** the failure is visible (non-2xx, or alerting), never a silent 200.
2. **Given** a panel redeploy, **When** the new container starts, **Then** the panel route is served from a file-provider alias, as Studio's is, with no Docker-provider re-discovery gap.

---

### User Story 4 — Schema changes ship without risking the control-plane database (P1)

A maintainer adds a required column to a populated table and deploys. The panel migrates and starts, with no crash-loop and no `--force-reset`.

**Why P1:** `prisma db push` crash-looped production once (#75). The only "fix" it offers is dropping every user and project.

**Independent Test:** on a throwaway database seeded with rows, apply a migration that adds a required column with a default, run the deploy entrypoint, and assert the panel starts with the rows intact.

**Acceptance Scenarios:**
1. **Given** versioned migrations (`prisma migrate deploy`, #78), **When** the panel container starts, **Then** pending migrations apply as an explicit step before the server boots.
2. **Given** a migration that would lose data, **When** it's applied, **Then** it fails before the server starts and leaves the old schema intact.

---

### User Story 5 — Stay on a supported framework line (P2)

The panel runs on Next.js 16 (#74), with type-check, unit tests, build, and the Auth.js and Studio-gateway flows all green.

**Why P2:** this is security and support exposure, not a current defect. The Dependabot PRs (#128–#132, including `eslint-config-next` 16) are blocked on it.

**Independent Test:** `npm run type-check && npm test && npm run build`, then `scripts/e2e-platform.py` green against a deployed preview.

---

### User Story 6 — Cyclically maintain the ledger (ongoing)

Whenever a review, an incident or a harness run finds debt, it becomes a task in `tasks.md` with an acceptance proof. A closed item records the commit that closed it.

## Functional Requirements

- **FR-001**: The platform MUST reconcile control-plane project rows against the data plane, and MUST NOT report a project as active when it has no containers.
- **FR-002**: Platform-wide passes (backups, gateway sync, health) MUST skip and log a broken tenant without failing the others. The gateway half shipped in `0daee48`.
- **FR-003**: Object upload MUST succeed on any project with storage enabled.
- **FR-004**: Deploy triggers MUST fail visibly when they don't deploy.
- **FR-005**: The panel route MUST stay available across its own redeploy.
- **FR-006**: Control-plane schema changes MUST ship as versioned migrations applied by an explicit deploy step.
- **FR-007**: The realtime container's healthcheck MUST report healthy when realtime is serving (#66).
- **FR-008**: Every fix MUST reference the issue it closes. Commits that cite a wrong number are corrected in this ledger (see Notes).

## Success Criteria

- **SC-001**: Zero projects whose control-plane status disagrees with `docker ps`, checked by a test.
- **SC-002**: A storage upload and download round-trip passes in `scripts/e2e-platform.py`.
- **SC-003**: No 503 window on the panel during a redeploy (1-second polling).
- **SC-004**: Adding a required column to a populated table deploys without manual intervention.
- **SC-005**: `scripts/e2e-platform.py` stays green after every ledger item.

## Non-goals

- New features. Anything user-visible beyond fixing a defect belongs in a feature spec.
- Multi-node or HA. This is out of scope platform-wide (see `000-wayfinding/map.md`).

## Edge Cases

- A ghost row that does own data, such as a database volume without containers: back up first, then ask the owner.
- A project created before the slim-compose era (11-container layout) is reconciled without being forced onto the new layout. That migration is spec 010 phase 6.
- A webhook secret rotated on the git host but not in Coolify.

## Assumptions

- Single node (z370n) under Coolify. Traefik is the edge.
- The panel container runs as root with `/data` mounted. Operators on the host may lack write access to `/data/projects/*`.

## Notes

**Closed items, kept for the record:** #77 (Auth.js redirect to localhost), #104 (gateway container not namespaced, `d637383`), #105 (app middleware treats an unreachable backend as logged out).

**Fixed without an issue, or under a wrong number:**
- `0daee48` cites "#164", which did not exist at the time. It fixed gateway sync, where one tenant's failed network join aborted routing for every tenant. Issue #164 now exists, but it is a different topic (the external database endpoint).
- `1562063` and `6a424ec` cite "#162", which is actually the open PR "stop claiming a cloud region". They made storage, realtime and functions selectable at project creation, and set `STORAGE_TENANT_ID`. The work belongs to #148 / #156.
- Still open from that work: adding a stripped optional service back to an **existing** project's compose (`applyServiceGroups` can only start services already in the file). Tracked under #148.

**Ledger state when seeded:** open #66, #74, #75, #78, #106, #108, #161, #163. Closed #77, #104, #105.
