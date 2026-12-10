# Feature Specification: Hardening, Docs & Release

**Tracking:** milestone 7 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/7>

**Feature Directory**: `specs/008-hardening-docs-and-release/`
**Created**: 2026-12-10
**Status**: Open. Pieces exist: `scripts/e2e-platform.py` is the standing end-to-end harness, `src/lib/secret-file.ts` and `cookie-domain.ts` exist, and a portable Coolify template shipped in `56c7c2a`. None of the 8 issues is closed.
**Authority**: `.specify/memory/constitution.md` (IV. data safety, V. regression gate)
**Input**: Milestone description: "Tests, docs, security review, release + template update." Issues #62, #71–#73, #113–#116.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tenant secrets can't be read by other local users or containers (Priority: P1)

Per-project secret files (`docker/.env`, `docker/.env.functions`) are written with mode `0600`, so nothing but the panel can read `POSTGRES_PASSWORD`, `JWT_SECRET` or the service keys (#113).

**Why this priority**: it's a multi-tenant secret leak on the host, and a constitution I violation.

**Independent Test**: create a project, then `stat -c %a` both files and assert `600`. Existing projects are fixed by a one-off migration.

**Acceptance Scenarios**:

1. **Given** project creation or an env update, **When** the file is written, **Then** its mode is `0600`.
2. **Given** a project created before the fix, **When** the migration runs, **Then** its files become `0600`.

---

### User Story 2 - A security review is done, and its high-severity findings are fixed before release (Priority: P1)

Cookie domain, session fixation, CSRF, rate limiting and secret storage are reviewed. Findings are filed, and high-severity ones are fixed before the release (#62).

**Why this priority**: the platform will hold real end users' data after the migration (spec 009).

**Independent Test**: the review document exists, with every finding linked to an issue. No high-severity issue is open at release time.

---

### User Story 3 - The full user path is tested end to end (Priority: P1)

A scripted run proves register → organization → project → Studio through the gateway → API with keys, locally or in CI (#72).

**Why this priority**: it's the regression gate (constitution V).

**Independent Test**: `scripts/e2e-platform.py` already covers 41 platform-API steps. Add the browser-path steps: register, org, Studio via gateway.

---

### User Story 4 - A fresh one-click install works without hand edits (Priority: P2)

Installing from the Coolify template gives a panel that knows its public URL, using `${SERVICE_FQDN_PANEL}` instead of localhost (#115). The release pipeline publishes images and bumps the version, including for fork-originated merges (#114, #73).

**Independent Test**: deploy the template on a clean Coolify instance. Sign-in redirects use the public host. A merged fork PR produces a version bump.

---

### User Story 5 - Docs match the system (Priority: P2)

Setup, auth providers, the RBAC matrix, the system DB, backups and migration are documented (#71). Edge-function secret edge cases are fixed or documented (#116).

---

### Edge Cases

- A secret value containing `#`, `$` or surrounding whitespace (#116): quoted or rejected, never mis-parsed.
- A compose file missing when secrets are written: a clear error, never a partial write.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every file holding tenant secrets MUST be written with mode `0600`.
- **FR-002**: A release MUST NOT ship with an open high-severity security finding.
- **FR-003**: The Coolify template MUST derive public URLs from Coolify's magic variables.
- **FR-004**: The version bump MUST work for fork-originated merges, or fail loudly.
- **FR-005**: The end-to-end harness MUST cover the browser path to Studio.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 tenant secret files with mode other than `600` on the host.
- **SC-002**: A one-click install signs in on its public host with no manual env edits.
- **SC-003**: A tagged release publishes images to Docker Hub and GHCR, with a CHANGELOG entry.

## Assumptions

- Single-node Coolify remains the reference install. The current version is `1.1.0`.

## Notes

- Related: `scripts/e2e-platform.py`, `docs/TESTING.md`, `deploy/coolify/`.
