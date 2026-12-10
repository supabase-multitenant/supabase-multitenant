# Feature Specification: Supabase-like UX

**Feature Directory**: `specs/006-supabase-like-ux`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: organizations, org pages and a project overview exist in `src/app` (`org`, `organizations`, `project`), yet most issues are still open on GitHub. Check with `/speckit-converge`. 22 open / 1 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Supabase-like UX**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Organizations, projects grid, new-project wizard, project overview.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#89](https://github.com/supabase-multitenant/supabase-multitenant/issues/89) | Note: the mockup's project route is a dangling link (no route file) | open | P1 | bug, ux |
| [#48](https://github.com/supabase-multitenant/supabase-multitenant/issues/48) | Organizations model + migration from flat projects | open | P2 | ux |
| [#49](https://github.com/supabase-multitenant/supabase-multitenant/issues/49) | Organizations list page (search, org card with plan + project count) | open | P2 | ux |
| [#50](https://github.com/supabase-multitenant/supabase-multitenant/issues/50) | New organization wizard (name, type, plan) | open | P2 | ux |
| [#51](https://github.com/supabase-multitenant/supabase-multitenant/issues/51) | Org layout + sidebar (Projects, Team, Integrations, Usage, Billing, Org Settings) | open | P2 | ux |
| [#52](https://github.com/supabase-multitenant/supabase-multitenant/issues/52) | Projects grid (cards: name, region, status, kebab, search/sort/filter) | open | P2 | ux |
| [#53](https://github.com/supabase-multitenant/supabase-multitenant/issues/53) | New project wizard (org, GitHub, name, password+generator, region, Security toggles, Advanced) | open | P2 | ux |
| [#54](https://github.com/supabase-multitenant/supabase-multitenant/issues/54) | Project overview page (status, compute, primary DB card, Get connected tiles, metrics) | open | P2 | ux |
| [#55](https://github.com/supabase-multitenant/supabase-multitenant/issues/55) | Project settings pages (General, API keys, Database, Auth, Storage, Edge Functions, Realtime, Logs, Integrations, Advisors) | open | P2 | ux |
| [#56](https://github.com/supabase-multitenant/supabase-multitenant/issues/56) | Global header: breadcrumb, org switcher, Feedback, Cmd-K search, help, notifications, account menu | open | P2 | ux |
| [#57](https://github.com/supabase-multitenant/supabase-multitenant/issues/57) | Theme switcher (System/Dark/Light/Classic Dark) + dark design tokens | open | P2 | ux |
| [#58](https://github.com/supabase-multitenant/supabase-multitenant/issues/58) | Visual parity checklist vs the 7 reference screenshots | open | P2 | ux |
| [#79](https://github.com/supabase-multitenant/supabase-multitenant/issues/79) | UX: port the mockup design system into the Next.js app (tokens, brand, surfaces, dark theme) | open | P2 | ux |
| [#80](https://github.com/supabase-multitenant/supabase-multitenant/issues/80) | UX: port mockup components (brand, theme-toggle, site-header, app-topbar) + needed UI primitives | open | P2 | ux |
| [#81](https://github.com/supabase-multitenant/supabase-multitenant/issues/81) | UX: home / landing page from the mockup | open | P2 | ux |
| [#82](https://github.com/supabase-multitenant/supabase-multitenant/issues/82) | UX: restyle the login page to the mockup design (split layout, OAuth buttons, theme toggle) | open | P2 | auth, ux |
| [#83](https://github.com/supabase-multitenant/supabase-multitenant/issues/83) | Data: Organization + OrganizationMember models, projects belong to an organization | open | P2 | rbac, ux |
| [#84](https://github.com/supabase-multitenant/supabase-multitenant/issues/84) | API: /api/organizations CRUD (list, create, get) with RBAC | open | P2 | rbac, ux |
| [#85](https://github.com/supabase-multitenant/supabase-multitenant/issues/85) | UX: organizations page (search + create-organization dialog) wired to real data | open | P2 | ux |
| [#86](https://github.com/supabase-multitenant/supabase-multitenant/issues/86) | UX: organization dashboard (sidebar, projects grid, plan usage) wired to real data | open | P2 | ux |
| [#87](https://github.com/supabase-multitenant/supabase-multitenant/issues/87) | UX: new-project dialog wired to the real provisioning pipeline | open | P2 | ux |
| [#117](https://github.com/supabase-multitenant/supabase-multitenant/issues/117) | UX: projects claim a fabricated cloud region ("Self-hosted · eu-central-1") on a single node | open | P2 | ux, platform |
| [#88](https://github.com/supabase-multitenant/supabase-multitenant/issues/88) | UX: per-project dashboard page (project overview) — MISSING from the mockup | closed | P2 | ux |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Note: the mockup's project route is a dangling link (no route file) (P1) — [#89](https://github.com/supabase-multitenant/supabase-multitenant/issues/89), open

`src/routes/org.$orgId.tsx` navigates to `to="/project/$projectId"` but the mockup ships
no matching route (`index`, `login`, `organizations`, `org.$orgId`, `__root` only). Anyone
clicking a project in the mockup hits the 404 component. Filed so it is not mistaken for a
porting regression — the project dashboard is a build task (see the per-project dashboard
ticket).

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US2 - Organizations model + migration from flat projects (P2) — [#48](https://github.com/supabase-multitenant/supabase-multitenant/issues/48), open

**Acceptance**:

- Migration runs on the live panel without data loss.

### US3 - Organizations list page (search, org card with plan + project count) (P2) — [#49](https://github.com/supabase-multitenant/supabase-multitenant/issues/49), open

**Acceptance**:

- Matches reference layout in dark theme.

### US4 - New organization wizard (name, type, plan) (P2) — [#50](https://github.com/supabase-multitenant/supabase-multitenant/issues/50), open

**Acceptance**:

- Creating an org lands on its Projects page.

### US5 - Org layout + sidebar (Projects, Team, Integrations, Usage, Billing, Org Settings) (P2) — [#51](https://github.com/supabase-multitenant/supabase-multitenant/issues/51), open

**Acceptance**:

- Sidebar routes exist; active state correct.

### US6 - Projects grid (cards: name, region, status, kebab, search/sort/filter) (P2) — [#52](https://github.com/supabase-multitenant/supabase-multitenant/issues/52), open

**Acceptance**:

- Grid + list views; search/sort/filter work.

### US7 - New project wizard (org, GitHub, name, password+generator, region, Security toggles, Advanced) (P2) — [#53](https://github.com/supabase-multitenant/supabase-multitenant/issues/53), open

**Acceptance**:

- Wizard creates a project with the toggles actually applied to the generated stack.

### US8 - Project overview page (status, compute, primary DB card, Get connected tiles, metrics) (P2) — [#54](https://github.com/supabase-multitenant/supabase-multitenant/issues/54), open

**Acceptance**:

- Live data from the project's stack; Copy buttons work.

### US9 - Project settings pages (General, API keys, Database, Auth, Storage, Edge Functions, Realtime, Logs, Integrations, Advisors) (P2) — [#55](https://github.com/supabase-multitenant/supabase-multitenant/issues/55), open

**Acceptance**:

- Each page exists with real (or clearly-stubbed) data; API keys page shows anon/service_role.

### US10 - Global header: breadcrumb, org switcher, Feedback, Cmd-K search, help, notifications, account menu (P2) — [#56](https://github.com/supabase-multitenant/supabase-multitenant/issues/56), open

**Acceptance**:

- Search filters projects/orgs; account menu has Account, Feature previews, Changelog, Theme, Timezone, Sign out.

### US11 - Theme switcher (System/Dark/Light/Classic Dark) + dark design tokens (P2) — [#57](https://github.com/supabase-multitenant/supabase-multitenant/issues/57), open

**Acceptance**:

- Theme persists; matches reference dark palette.

### US12 - Visual parity checklist vs the 7 reference screenshots (P2) — [#58](https://github.com/supabase-multitenant/supabase-multitenant/issues/58), open

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US13 - UX: port the mockup design system into the Next.js app (tokens, brand, surfaces, dark theme) (P2) — [#79](https://github.com/supabase-multitenant/supabase-multitenant/issues/79), open

**Acceptance**:

- Tokens + utilities available; existing components unaffected; build clean.

### US14 - UX: port mockup components (brand, theme-toggle, site-header, app-topbar) + needed UI primitives (P2) — [#80](https://github.com/supabase-multitenant/supabase-multitenant/issues/80), open

**Acceptance**:

- Components render in the Next app; theme toggle persists; dropdown/dialog work.

### US15 - UX: home / landing page from the mockup (P2) — [#81](https://github.com/supabase-multitenant/supabase-multitenant/issues/81), open

**Acceptance**:

- Renders on `/`, matches the mockup layout in dark theme.

### US16 - UX: restyle the login page to the mockup design (split layout, OAuth buttons, theme toggle) (P2) — [#82](https://github.com/supabase-multitenant/supabase-multitenant/issues/82), open

**Acceptance**:

- Visual parity; credentials sign-in still works end-to-end.

### US17 - Data: Organization + OrganizationMember models, projects belong to an organization (P2) — [#83](https://github.com/supabase-multitenant/supabase-multitenant/issues/83), open

**Acceptance**:

- Migration preserves all projects; existing panel still works.

### US18 - API: /api/organizations CRUD (list, create, get) with RBAC (P2) — [#84](https://github.com/supabase-multitenant/supabase-multitenant/issues/84), open

**Acceptance**:

- Non-members get 403; creation assigns the caller as owner.

### US19 - UX: organizations page (search + create-organization dialog) wired to real data (P2) — [#85](https://github.com/supabase-multitenant/supabase-multitenant/issues/85), open

**Acceptance**:

- Creating an org persists and appears in the list and on the board?

### US20 - UX: organization dashboard (sidebar, projects grid, plan usage) wired to real data (P2) — [#86](https://github.com/supabase-multitenant/supabase-multitenant/issues/86), open

**Acceptance**:

- Real projects listed; status reflects project state.

### US21 - UX: new-project dialog wired to the real provisioning pipeline (P2) — [#87](https://github.com/supabase-multitenant/supabase-multitenant/issues/87), open

**Acceptance**:

- Creating from the dialog provisions a real project and it appears in the grid.

### US22 - UX: projects claim a fabricated cloud region ("Self-hosted · eu-central-1") on a single node (P2) — [#117](https://github.com/supabase-multitenant/supabase-multitenant/issues/117), open

The UI claims a cloud region for projects that run on **one self-hosted node** — the same class of
fabricated provider claim already removed elsewhere (`AWS · <region>` → `Self-hosted`, and the
deleted pricing/billing panels).

Observed on a freshly created project (`Project101_of_org202`, org `org202`):

```
Self-hosted · eu-central-1
```

The box is a single host (`z370n`). There is no region, no zone, no second datacentre.

**Acceptance**:

- A newly created project shows `Self-hosted` and nothing that names a cloud region.
- `grep -rn 'eu-central-1\|us-east-1' src/` returns no user-facing strings.
- No screen offers a choice the deployment cannot honour.

### US23 - UX: per-project dashboard page (project overview) — MISSING from the mockup (P2) — [#88](https://github.com/supabase-multitenant/supabase-multitenant/issues/88), done (closed)

**Acceptance**:

- Navigating from the org grid lands on a working project dashboard with real values.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #89 (Note: the mockup's project route is a dangling link (no route file)).
- **FR-002**: The system MUST satisfy the acceptance test of #48 (Organizations model + migration from flat projects).
- **FR-003**: The system MUST satisfy the acceptance test of #49 (Organizations list page (search, org card with plan + project count)).
- **FR-004**: The system MUST satisfy the acceptance test of #50 (New organization wizard (name, type, plan)).
- **FR-005**: The system MUST satisfy the acceptance test of #51 (Org layout + sidebar (Projects, Team, Integrations, Usage, Billing, Org Settings)).
- **FR-006**: The system MUST satisfy the acceptance test of #52 (Projects grid (cards: name, region, status, kebab, search/sort/filter)).
- **FR-007**: The system MUST satisfy the acceptance test of #53 (New project wizard (org, GitHub, name, password+generator, region, Security toggles, Advanced)).
- **FR-008**: The system MUST satisfy the acceptance test of #54 (Project overview page (status, compute, primary DB card, Get connected tiles, metrics)).
- **FR-009**: The system MUST satisfy the acceptance test of #55 (Project settings pages (General, API keys, Database, Auth, Storage, Edge Functions, Realtime, Logs, Integrations, Advisors)).
- **FR-010**: The system MUST satisfy the acceptance test of #56 (Global header: breadcrumb, org switcher, Feedback, Cmd-K search, help, notifications, account menu).
- **FR-011**: The system MUST satisfy the acceptance test of #57 (Theme switcher (System/Dark/Light/Classic Dark) + dark design tokens).
- **FR-012**: The system MUST satisfy the acceptance test of #58 (Visual parity checklist vs the 7 reference screenshots).
- **FR-013**: The system MUST satisfy the acceptance test of #79 (UX: port the mockup design system into the Next.js app (tokens, brand, surfaces, dark theme)).
- **FR-014**: The system MUST satisfy the acceptance test of #80 (UX: port mockup components (brand, theme-toggle, site-header, app-topbar) + needed UI primitives).
- **FR-015**: The system MUST satisfy the acceptance test of #81 (UX: home / landing page from the mockup).
- **FR-016**: The system MUST satisfy the acceptance test of #82 (UX: restyle the login page to the mockup design (split layout, OAuth buttons, theme toggle)).
- **FR-017**: The system MUST satisfy the acceptance test of #83 (Data: Organization + OrganizationMember models, projects belong to an organization).
- **FR-018**: The system MUST satisfy the acceptance test of #84 (API: /api/organizations CRUD (list, create, get) with RBAC).
- **FR-019**: The system MUST satisfy the acceptance test of #85 (UX: organizations page (search + create-organization dialog) wired to real data).
- **FR-020**: The system MUST satisfy the acceptance test of #86 (UX: organization dashboard (sidebar, projects grid, plan usage) wired to real data).
- **FR-021**: The system MUST satisfy the acceptance test of #87 (UX: new-project dialog wired to the real provisioning pipeline).
- **FR-022**: The system MUST satisfy the acceptance test of #117 (UX: projects claim a fabricated cloud region ("Self-hosted · eu-central-1") on a single node).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
