# Feature Specification: Supabase Cloud parity (P0–P3 gap inventory)

**Feature Directory**: `specs/011-supabase-cloud-parity`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: in progress: P0 #145 and #160 are closed; P1 and below are open. 15 open / 3 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub issues without a milestone. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Closes the gaps listed in `docs/parity-gap.md`, in priority order. Cloud is the reference product.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#146](https://github.com/supabase-multitenant/supabase-multitenant/issues/146) | P0: OAuth providers — per-project provider configuration in the panel | open | P0 | auth, feature |
| [#147](https://github.com/supabase-multitenant/supabase-multitenant/issues/147) | P1: auth email per project — SMTP, sender, templates | open | P1 | auth, feature |
| [#148](https://github.com/supabase-multitenant/supabase-multitenant/issues/148) | P1: service opt-in per project — realtime, storage, functions — with live status | open | P1 | feature, lifecycle |
| [#149](https://github.com/supabase-multitenant/supabase-multitenant/issues/149) | P1: edge functions managed from the panel — deploy, list, secrets, logs | open | P1 | feature, functions |
| [#150](https://github.com/supabase-multitenant/supabase-multitenant/issues/150) | P1: backups — scheduled, downloadable, restorable | open | P1 | feature, backups |
| [#151](https://github.com/supabase-multitenant/supabase-multitenant/issues/151) | P1: logs — per-service, queryable from the panel | open | P1 | feature, observability |
| [#152](https://github.com/supabase-multitenant/supabase-multitenant/issues/152) | P1: custom domains + TLS, end to end | open | P1 | feature, domains |
| [#110](https://github.com/supabase-multitenant/supabase-multitenant/issues/110) | Google sign-in (+ OAuth invite-only gate) | open | P2 |  |
| [#153](https://github.com/supabase-multitenant/supabase-multitenant/issues/153) | P2: API key rotation with gateway refresh | open | P2 | security, feature |
| [#154](https://github.com/supabase-multitenant/supabase-multitenant/issues/154) | P2: usage and health per project — db size, connections, requests, MAU | open | P2 | feature, observability |
| [#155](https://github.com/supabase-multitenant/supabase-multitenant/issues/155) | P2: panel mail transport — invites and password resets by email | open | P2 | feature, panel |
| [#156](https://github.com/supabase-multitenant/supabase-multitenant/issues/156) | P2: storage parity — buckets, policies and a panel entry point | open | P2 | feature, storage |
| [#157](https://github.com/supabase-multitenant/supabase-multitenant/issues/157) | P3: database settings — Postgres config, extensions, network restrictions | open | P3 | feature, database |
| [#158](https://github.com/supabase-multitenant/supabase-multitenant/issues/158) | P3: branching and read replicas | open | P3 | feature, database |
| [#159](https://github.com/supabase-multitenant/supabase-multitenant/issues/159) | P3: audit log surface for the panel | open | P3 | security, feature |
| [#145](https://github.com/supabase-multitenant/supabase-multitenant/issues/145) | P0: new projects are born broken — DSNs missing and the panel env overrides each project .env | closed | P0 | bug, priority:critical |
| [#160](https://github.com/supabase-multitenant/supabase-multitenant/issues/160) | P0: backups dump only the public schema — restoring loses every end user | closed | P0 | feature |
| [#109](https://github.com/supabase-multitenant/supabase-multitenant/issues/109) | Password reset: hashed single-use tokens + pages | closed | P2 |  |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - P0: OAuth providers — per-project provider configuration in the panel (P0) — [#146](https://github.com/supabase-multitenant/supabase-multitenant/issues/146), open

Nothing. Providers are off for every project; GoTrue reads them from its environment and self-hosted Studio has no platform API to write to, so there is no surface at all.

**Acceptance**:

On a project page, enable a provider with real credentials, then complete an actual sign-in through /auth/v1/authorize and see the user row in auth.users. Providers: Google, GitHub, GitLab, Apple, Azure, Facebook, Slack, Spotify, Discord, LinkedIn + generic OIDC.

### US2 - P1: auth email per project — SMTP, sender, templates (P1) — [#147](https://github.com/supabase-multitenant/supabase-multitenant/issues/147), open

Every project ships the fake in-stack mailer (SMTP_HOST=supabase-mail) so no confirmation or recovery mail can actually be delivered, and the templates are the stack defaults.

**Acceptance**:

Set real SMTP for a project in the panel; a signup receives the confirmation mail and the link verifies. Edit one template and see the edited copy arrive.

### US3 - P1: service opt-in per project — realtime, storage, functions — with live status (P1) — [#148](https://github.com/supabase-multitenant/supabase-multitenant/issues/148), open

servicesForProject(optional) and slimProjectCompose exist but nothing calls them, so no project can turn a service on or off from the UI. project101 needed realtime+functions started by hand.

**Acceptance**:

Toggle realtime on for a project in the panel: the container starts, the API answers /realtime/v1, the project page shows it running, and toggling off stops it without data loss.

### US4 - P1: edge functions managed from the panel — deploy, list, secrets, logs (P1) — [#149](https://github.com/supabase-multitenant/supabase-multitenant/issues/149), open

Deploy works only by writing files into the project volumes dir and restarting the service (proven 2026-10-09) — there is no panel surface, and secrets exist in the DB but not next to a function list.

**Acceptance**:

Deploy a function from the panel, invoke it over the project API host, see it listed with its secret and its last invocations, and delete it — all without shell access.

### US5 - P1: backups — scheduled, downloadable, restorable (P1) — [#150](https://github.com/supabase-multitenant/supabase-multitenant/issues/150), open

project_backups + a backup route exist and a restore drill was run, but there is no schedule, no download/upload, and no visible age/size per project.

**Acceptance**:

A project takes a scheduled backup without a cron daemon (in-process), the panel lists it with age and size, one click restores it, and the restored database answers the API with the pre-backup rows.

### US6 - P1: logs — per-service, queryable from the panel (P1) — [#151](https://github.com/supabase-multitenant/supabase-multitenant/issues/151), open

Containers log to the host; the panel shows nothing. Debugging means `docker logs` over SSH.

**Acceptance**:

Open a project, pick a service and a severity, see recent lines, and follow them live while a request runs.

### US7 - P1: custom domains + TLS, end to end (P1) — [#152](https://github.com/supabase-multitenant/supabase-multitenant/issues/152), open

Domain fields and Traefik generation exist; verification and certificate state are not surfaced, and no project has ever had a custom domain applied.

**Acceptance**:

Add a domain to a project, see DNS instructions, watch it move from pending to verified, and reach the project API on that domain over HTTPS with a valid certificate.

### US8 - Google sign-in (+ OAuth invite-only gate) (P2) — [#110](https://github.com/supabase-multitenant/supabase-multitenant/issues/110), open

**"Continue with Google"** now works the same way as GitHub: it appears on the sign-in
screen as soon as both values are set, and disappears if either is removed.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US9 - P2: API key rotation with gateway refresh (P2) — [#153](https://github.com/supabase-multitenant/supabase-multitenant/issues/153), open

Keys exist per project but cannot be rotated from the panel; the shared gateway embeds each tenant's keys, so a rotation that forgets the gateway would reject every valid key.

**Acceptance**:

Rotate a project key: the panel writes the new keys, regenerates the shared gateway, and the old key is rejected while the new one works (both asserted).

### US10 - P2: usage and health per project — db size, connections, requests, MAU (P2) — [#154](https://github.com/supabase-multitenant/supabase-multitenant/issues/154), open

Nothing but container up/down. The host has the data (docker stats, pg_database_size) but the panel does not collect or show it.

**Acceptance**:

A project page shows database size, active connections and request count, refreshing on load.

### US11 - P2: panel mail transport — invites and password resets by email (P2) — [#155](https://github.com/supabase-multitenant/supabase-multitenant/issues/155), open

The panel returns the invite/reset link in the API response and tells the caller delivery="link". Honest, but not the product experience, and it leaks account existence.

**Acceptance**:

With SMTP configured, an invitation reaches the invited address and every confirmation sentence becomes identical for known and unknown addresses (enumeration resistance restored).

### US12 - P2: storage parity — buckets, policies and a panel entry point (P2) — [#156](https://github.com/supabase-multitenant/supabase-multitenant/issues/156), open

The storage service runs and Studio reaches it, but the panel does not link to it and the on-demand group makes it easy to have no storage at all without noticing.

**Acceptance**:

From a project page: enable storage, create a bucket, upload a file through the API with the anon key, and download it via the public URL.

### US13 - P3: database settings — Postgres config, extensions, network restrictions (P3) — [#157](https://github.com/supabase-multitenant/supabase-multitenant/issues/157), open

Extensions and roles are reachable through Studio; Postgres config and network restrictions have no surface, and the stack ships with values chosen for a single-tenant install.

**Acceptance**:

Set a Postgres parameter for one project, restart it, and observe the change — without touching another project on the same host.

### US14 - P3: branching and read replicas (P3) — [#158](https://github.com/supabase-multitenant/supabase-multitenant/issues/158), open

Not built. Parked deliberately: enterprise breadth was called useless for the current goal, and both are large (copy-on-write storage / streaming replication).

**Acceptance**:

Recorded, not scheduled. Revisit when a real project needs a preview environment or a read replica.

### US15 - P3: audit log surface for the panel (P3) — [#159](https://github.com/supabase-multitenant/supabase-multitenant/issues/159), open

audit_logs rows are written but never shown.

**Acceptance**:

The organization page lists recent audit entries with actor, action and target.

### US16 - P0: new projects are born broken — DSNs missing and the panel env overrides each project .env (P0) — [#145](https://github.com/supabase-multitenant/supabase-multitenant/issues/145), done (closed)

createProject writes POSTGRES_HOST/PORT/DB but not the per-service DSNs, and the panel runs `docker compose` with its own POSTGRES_PASSWORD/DATABASE_URL in the environment. Compose interpolation prefers the process env, so every new tenant boots with the PANEL credentials and crash-loops (auth/rest/storage/realtime). Found 2026-10-09 on project101, restored by hand.

**Acceptance**:

Create a project through the API, then read the real containers: auth, rest, storage, realtime and functions are all healthy with zero manual steps, and the panel env is provably not passed to compose (assert on the child environment).

### US17 - P0: backups dump only the public schema — restoring loses every end user (P0) — [#160](https://github.com/supabase-multitenant/supabase-multitenant/issues/160), done (closed)

`DEFAULT_SCHEMAS = ['public']` in `src/lib/backup.ts`: scheduled and manual backups dump only `public`. `auth.users`, storage metadata and `supabase_migrations` are not included. Platform schemas are opt-in because restoring them into a fresh project clashes with its own init scripts. Found while adding the in-process scheduler (8465931), which now takes these backups every 24h.

**Acceptance**:

Create a project, create an end user through Auth, take a backup, restore it into a new project, and sign in as that end user there. The sign-in succeeds.

### US18 - Password reset: hashed single-use tokens + pages (P2) — [#109](https://github.com/supabase-multitenant/supabase-multitenant/issues/109), done (closed)

`6605257` — the "Forgot password?" text on the login page was an inert placeholder;
it is now a working flow.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #146 (P0: OAuth providers — per-project provider configuration in the panel).
- **FR-002**: The system MUST satisfy the acceptance test of #147 (P1: auth email per project — SMTP, sender, templates).
- **FR-003**: The system MUST satisfy the acceptance test of #148 (P1: service opt-in per project — realtime, storage, functions — with live status).
- **FR-004**: The system MUST satisfy the acceptance test of #149 (P1: edge functions managed from the panel — deploy, list, secrets, logs).
- **FR-005**: The system MUST satisfy the acceptance test of #150 (P1: backups — scheduled, downloadable, restorable).
- **FR-006**: The system MUST satisfy the acceptance test of #151 (P1: logs — per-service, queryable from the panel).
- **FR-007**: The system MUST satisfy the acceptance test of #152 (P1: custom domains + TLS, end to end).
- **FR-008**: The system MUST satisfy the acceptance test of #110 (Google sign-in (+ OAuth invite-only gate)).
- **FR-009**: The system MUST satisfy the acceptance test of #153 (P2: API key rotation with gateway refresh).
- **FR-010**: The system MUST satisfy the acceptance test of #154 (P2: usage and health per project — db size, connections, requests, MAU).
- **FR-011**: The system MUST satisfy the acceptance test of #155 (P2: panel mail transport — invites and password resets by email).
- **FR-012**: The system MUST satisfy the acceptance test of #156 (P2: storage parity — buckets, policies and a panel entry point).
- **FR-013**: The system MUST satisfy the acceptance test of #157 (P3: database settings — Postgres config, extensions, network restrictions).
- **FR-014**: The system MUST satisfy the acceptance test of #158 (P3: branching and read replicas).
- **FR-015**: The system MUST satisfy the acceptance test of #159 (P3: audit log surface for the panel).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
