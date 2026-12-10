# Feature Specification: Supabase-like UX

**Tracking:** milestone 5 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/5>

**Feature Directory**: `specs/006-supabase-like-ux/`
**Created**: 2026-12-10
**Status**: Largely built, mostly not closed. Organizations (model, API, list, dashboard), the Team page, the project page, the landing page, the restyled login and the theme toggle all exist (`90c67c1` integrated the React/Vite mockup). 22 of 23 issues are still open. Real remaining gaps: the fake cloud region (#117, fix in open PR #162), the per-project settings pages (#55), the global header's Cmd-K and notifications (#56), and the visual-parity checklist (#58).
**Authority**: `.specify/memory/constitution.md` (III. parity, verified), `docs/parity-gap.md`
**Input**: Milestone description: "Organizations, projects grid, new-project wizard, project overview." Issues #48–#58, #79–#89, #117. Reference: the 7 Supabase.com screenshots and `ux-mockup-react-vite-supabase-multitenant/`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Organizations own projects (Priority: P1) — built

A user belongs to one or more organizations. Every project belongs to one, and the user switches between them (#48, #83, #84).

**Why this priority**: it's the tenancy model every other screen and permission hangs off.

**Independent Test**: `GET /api/organizations` lists only the caller's organizations. `POST` makes the caller owner. A non-member gets 403 on `GET /api/organizations/[id]`.

**Acceptance Scenarios**:

1. **Given** the migration from flat projects, **When** it ran on the live panel, **Then** every existing project ended up in an organization with no data loss.
2. **Given** a user creates an organization, **When** it's saved, **Then** they are its owner and land on its projects page.

---

### User Story 2 - Organization pages look and work like Supabase's (Priority: P1) — built, needs parity check

The organizations list (search; card with plan and project count), the new-organization dialog (name, type, plan), and the org layout (sidebar for Projects, Team, Integrations, Usage, Billing and Settings; projects grid with status, search, sort and filter) match the reference (#49–#52, #85, #86).

**Why this priority**: the product promise is "Supabase Cloud, self-hosted". Familiar screens are part of that.

**Independent Test**: walk the visual-parity checklist (#58) against the reference screenshots. Every row passes, or its gap is filed as an issue.

**Acceptance Scenarios**:

1. **Given** an org with paused and active projects, **When** the grid renders, **Then** status badges reflect the real container state, and search, sort and filter work.
2. **Given** the sidebar, **When** a link is clicked, **Then** its route exists, or shows an honest "not available on self-hosted" state.

---

### User Story 3 - Creating a project from the dialog provisions a real project (Priority: P1)

The new-project dialog (organization, name, DB password with generator and strength bar, security toggles, optional services) calls the real provisioning pipeline. The toggles actually change the generated stack (#53, #87).

**Why this priority**: it's the primary action of the product.

**Independent Test**: create a project from the UI with "automatic RLS" off and storage on. Assert the stack's settings and that the storage container exists.

**Acceptance Scenarios**:

1. **Given** the dialog, **When** the user submits, **Then** a project is provisioned and appears in the grid with live status.
2. **Given** a security toggle, **When** it's set, **Then** the generated stack reflects it. A toggle that isn't implemented is not shown.
3. **Given** a single-node install, **When** the dialog renders, **Then** it offers no cloud region (#117) and never claims "eu-central-1".

---

### User Story 4 - A project page shows real status and how to connect (Priority: P1) — partly built

The project overview shows status, the primary database card, "Get connected" tiles (framework, server, direct, ORM, MCP, API keys) with working copy buttons, and live metrics (#54, #88).

**Why this priority**: the first thing a developer needs after creation is the URL and the keys.

**Independent Test**: open `/project/[id]` and copy the anon key and API URL. A `curl` to `/rest/v1/` with them returns 200.

---

### User Story 5 - Project settings pages (Priority: P2)

General, API keys, Database, Auth, Storage, Edge Functions, Realtime, Logs and Integrations exist. Each shows real data or a clearly labelled stub (#55). Some already have panel surfaces (auth providers, logs, usage, backups, AI settings).

**Independent Test**: every sidebar entry renders. The API keys page shows the anon and service_role keys.

---

### User Story 6 - Global chrome: header, search, theme, landing, login (Priority: P3)

Breadcrumb, org switcher, Cmd-K search over projects and orgs, help, an account menu, and a theme switcher (System/Dark/Light) that persists. There's also a public landing page and a split-layout login with provider buttons (#56, #57, #79–#82).

**Independent Test**: Cmd-K filters projects. The theme persists across a reload. `/` renders without auth.

---

### Edge Cases

- A project with no organization (legacy): shown, and scoped correctly. The underlying model fix is #143.
- An org with zero projects: an empty state with "New project".
- An OAuth button whose provider isn't configured: hidden.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every project MUST belong to an organization, and every org page MUST be scoped by membership.
- **FR-002**: The UI MUST NOT claim capabilities the platform lacks, such as cloud regions or billing (#117).
- **FR-003**: Creation toggles MUST change the provisioned stack or not be offered.
- **FR-004**: Status shown in the UI MUST come from live runtime state.

### Key Entities

- **Organization**: name, slug, plan, type, owner.
- **Project**: name, slug, organization, status, enabled services.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The visual-parity checklist (#58) has every row green or ticketed.
- **SC-002**: No UI string claims a region or provider the node doesn't have.
- **SC-003**: Every issue in the milestone is closed with evidence, or explicitly re-scoped.

## Assumptions

- The dark theme from the mockup is the default. Billing pages stay out (there's no billing).

## Notes

- Closed: #88 (project dashboard built).
- #89 is a note about the mockup, not work. Close it.
- Open PR #162, "stop claiming a cloud region", addresses #117.
- Issue map: US1 #48 #83 #84 · US2 #49 #50 #51 #52 #85 #86 · US3 #53 #87 #117 · US4 #54 #88 · US5 #55 · US6 #56 #57 #79 #80 #81 #82 · checklist #58 · note #89.
