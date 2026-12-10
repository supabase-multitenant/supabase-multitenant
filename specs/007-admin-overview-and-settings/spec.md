# Feature Specification: Admin Overview & Settings

**Tracking:** milestone 6 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/6>

**Feature Directory**: `specs/007-admin-overview-and-settings/`
**Created**: 2026-12-10
**Status**: Partly built. `/admin` exists for system administrators (sections: Accounts, Organizations, Projects), gated by `src/lib/system-admin.ts`, which re-reads `users.role` from the DB on every request. A panel-domain setting exists (`/api/settings/panel-domain`). Missing: disabling users from the UI, defaults for new projects, and live DB health on the overview. All 3 issues are open.
**Authority**: `.specify/memory/constitution.md`, spec 005 (registry), #139 (system admin gating, spec 012)
**Input**: Milestone description: "Admin page: all DBs, users, roles, system health, settings." Issues #59, #60, #61.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The operator sees the whole platform on one page (Priority: P1)

A system administrator opens `/admin` and sees every account, organization and project with its status and health. Anyone who isn't a system admin, including an organization owner, gets 403 (#59).

**Why this priority**: platform operations are otherwise SQL and shell.

**Independent Test**: as a system admin, `/admin` lists all projects, including other organizations'. As an org owner who isn't a system admin, `/admin` returns 403.

**Acceptance Scenarios**:

1. **Given** a system admin, **When** they open `/admin`, **Then** every project shows with live status and size, read from the registry (spec 005) or the runtime.
2. **Given** an organization owner, **When** they request `/admin`, **Then** they get 403. No organization role implies system authority.

---

### User Story 2 - The operator disables an account (Priority: P1)

A system admin disables a user. The user can't sign in, and their existing sessions stop working (#61).

**Why this priority**: it's the incident-response primitive for a compromised account.

**Independent Test**: disable a user who has an active session. Their next request fails and a fresh sign-in is refused.

**Acceptance Scenarios**:

1. **Given** `users.disabled = true`, **When** that user signs in, **Then** sign-in is refused.
2. **Given** an active session, **When** the user is disabled, **Then** the next request is rejected. This relies on #76 (spec 004), or on the DB re-check in the `jwt` callback.

---

### User Story 3 - Platform settings and defaults for new projects (Priority: P2)

A system admin edits the panel domain and the defaults applied to new projects (security toggles, default optional services). New projects pick them up (#60).

**Independent Test**: change the default optional services, create a project, and assert it got them.

---

### Edge Cases

- A system admin disabling themselves: refused if they're the last system admin.
- A demoted admin with a cached token: system authority is re-read from the DB, so access is lost immediately.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `/admin` and its APIs MUST be restricted to system administrators (`users.role`), checked against the DB on each request.
- **FR-002**: Disabling a user MUST block sign-in and invalidate existing sessions.
- **FR-003**: Platform defaults MUST apply to projects created after the change, and MUST NOT alter existing ones.
- **FR-004**: Every admin write MUST be audited.

### Key Entities

- **PanelSettings**: panel domain and new-project defaults.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An org owner receives 403 from every `/admin` route, checked by a test.
- **SC-002**: A disabled user is locked out within one request.

## Assumptions

- The system-admin role model is the one in `src/lib/system-admin.ts` (`users.role`), not an organization role. #139 (spec 012) adds step-up (MFA) on top.

## Notes

- Related commits: `5d8821b` (system admin area), `7d89bde` (the platform owner is a system admin), `1351fdc` (admin lands on the system view).
