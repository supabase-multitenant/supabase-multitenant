# Feature Specification: Supabase Cloud Parity (P0–P3 gap inventory)

**Tracking:** `docs/parity-gap.md` — issues #145–#160 (no milestone) · board <https://github.com/orgs/supabase-multitenant/projects/1>

**Feature Directory**: `specs/011-supabase-cloud-parity/`
**Created**: 2026-12-10
**Status**: In progress. P0 #145 and #160 are closed, and #109 (password reset) is closed. Built but not closed:
- social providers per project (`87db1b4`, #146)
- platform SMTP for auth mail (`ac4cbc6`, #147)
- logs with severity filter and follow (`7621160`, #151)
- measured usage (`92457a5`, #154)
- scheduled backups plus download and import (#150, #127)
- storage, realtime and functions selectable at creation (#148/#156)

Open: #148 for existing projects, #149, #152, #153, #155, #156 end to end (blocked by #163), and P3.
**Authority**: `.specify/memory/constitution.md` (III. parity, verified), `docs/parity-gap.md`
**Input**: The parity inventory (2026-10-09), one issue per gap, each with a "what Cloud does / what we do / acceptance test" body. Issues #145–#160, #109, #110.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A new project works on first boot (Priority: P0) — done

Every service (auth, rest, storage, realtime, functions) connects on the first boot with the project's own credentials. There's no manual repair, and the panel's environment never leaks into a tenant (#145).

**Independent Test**: create a project via the API and read the real containers' env and health. All healthy, all with tenant DSNs.

---

### User Story 2 - End users sign in with Google, GitHub and others, per project (Priority: P0)

On a project page, the developer enables a provider and pastes the client id and secret. An end user then completes a real sign-in through `/auth/v1/authorize`, and a row appears in `auth.users` (#146; panel sign-in with Google is #110).

**Why this priority**: most apps can't launch without social login.

**Independent Test**: `scripts/e2e-platform.py` asserts that `/authorize` redirects to the provider with our client id (`cc61d75`). Closing requires one real round-trip with live Google credentials.

**Acceptance Scenarios**:

1. **Given** a provider enabled with real credentials, **When** a user completes the OAuth flow, **Then** an `auth.users` row exists with the provider identity.
2. **Given** a provider disabled, **When** `/authorize?provider=x` is called, **Then** it's rejected.

---

### User Story 3 - Auth emails are actually delivered (Priority: P1)

Signup confirmations, recovery, magic links, invites and email-change messages reach real inboxes through configured SMTP, using editable templates (#147). The panel's own invites and resets are emailed too, and every response sentence is identical for known and unknown addresses (#155).

**Why this priority**: without delivered mail, signup confirmation and password recovery are broken for end users.

**Independent Test**: set SMTP (for example Resend), sign up, and receive the confirmation; the link verifies. Edit a template and the edited copy arrives.

**Acceptance Scenarios**:

1. **Given** platform SMTP is configured, **When** an end user signs up, **Then** the confirmation mail arrives and the link verifies.
2. **Given** a reset request for an unknown address, **When** the panel answers, **Then** the response is byte-identical to the one for a known address.

---

### User Story 4 - Services are opted into per project, with live status (Priority: P1)

Toggling realtime, storage or functions on starts the service, the API answers on its path, and the project page shows it running. Toggling off stops it with no data loss. This works for **existing** projects too (#148).

**Why this priority**: half-done. Creation-time opt-in works, but a project created slim can't gain a service later.

**Independent Test**: on an existing slim project, toggle realtime on. `/realtime/v1` answers. Toggle it off; the container stops and the data remains.

---

### User Story 5 - Backups: scheduled, visible, downloadable, restorable (Priority: P1) — built, needs closing

In-process scheduled backups (no cron daemon). The panel lists each backup's age and size. One-click restore. Restore brings back end users and storage metadata (#150, #160).

**Independent Test**: covered by `scripts/e2e-platform.py` (restore, export, import, checksum).

---

### User Story 6 - Debug and observe without SSH (Priority: P1) — built, needs closing

Per-service logs with severity filter, search and live follow (#151). Database size, connections, end users, MAU, storage and container memory (#154).

---

### User Story 7 - Edge functions from the panel (Priority: P1)

Deploy, list, set secrets, view invocations and delete a function, all without shell access (#149).

**Independent Test**: deploy from the panel, invoke over the project host, see the function listed with its secret and last invocations, then delete it.

---

### User Story 8 - Custom domain with TLS (Priority: P1)

Add a domain, see DNS instructions, watch it go from pending to verified, and reach the API over HTTPS with a valid certificate (#152).

---

### User Story 9 - Rotate API keys safely (Priority: P2)

Rotating anon or service keys writes them and regenerates the shared gateway. The old key is rejected and the new one works, both asserted (#153).

---

### User Story 10 - Storage from the project page (Priority: P2)

Enable storage, create a bucket, upload with the anon key, download via the public URL (#156). Blocked by #163.

---

### User Story 11 - Database settings, branching, audit surface (Priority: P3)

Per-project Postgres parameters without affecting other projects (#157). Branching and read replicas are recorded, not scheduled (#158). An audit list on the organization page (#159, overlaps #142).

---

### User Story 12 - Connect to a project's database from outside the host (Priority: P1)

A developer takes the connection string from the project page and runs `supabase db push` (or Prisma migrations, or psql) from their own machine. It works over TLS with the project's credentials, and nothing else on the platform is reachable with them (#164).

**Why this priority**: every migration path assumes a real client can connect. Today the database publishes no host port, so the migration story (#90-#100) and "host a new app" (#103) are blocked for anyone not on the host.

**Independent Test**: from outside the host, `supabase db push --db-url postgresql://...` applies a migration to the test bed, and the change is visible through the project's REST API. The same credentials against another project's endpoint are refused.

**Acceptance Scenarios**:

1. **Given** a project, **When** its page is opened, **Then** it shows a TLS connection string and its pooler variant.
2. **Given** the direct or pooled endpoint, **When** a client connects without TLS, **Then** the connection is refused.
3. **Given** project A's credentials, **When** they are used against project B's endpoint, **Then** authentication fails and nothing about B is revealed.
4. **Given** an operator, **When** they rotate or revoke the endpoint credentials, **Then** existing connections are cut and the panel shows the new string after an audited action.

**Open design questions** (settle in `plan.md`): shared Supavisor (spec 010 phase 2, #121) versus a per-tenant Traefik SNI route versus a per-tenant TCP proxy; certificate strategy; and the connection/rate limits per tenant.

---

### Edge Cases

- A provider secret pasted with whitespace or newlines: trimmed or rejected, never written into env unquoted.
- SMTP misconfigured: failure surfaced in the panel, not swallowed.
- Key rotation while the gateway is down: rotation refused or rolled back, never half-applied.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A gap is closed only when its issue's acceptance test passes against the deployed system (constitution III).
- **FR-002**: `docs/parity-gap.md` MUST be updated in the same change that closes a gap.
- **FR-003**: Per-project configuration (providers, SMTP, services, keys) MUST NOT affect other projects.
- **FR-004**: Every closed gap SHOULD add a step to `scripts/e2e-platform.py`.

### Key Entities

- **Parity gap**: priority, Cloud behaviour, current behaviour, acceptance test, issue.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All P0 and P1 gaps closed with passing acceptance tests.
- **SC-002**: `docs/parity-gap.md`'s "already at parity" table lists only verified rows.

## Assumptions

- The panel and its UI are the surface for these features, because self-hosted Studio has no platform API.

## Notes

- Order of work: #146 real round-trip, #147/#155 delivered mail, #148 for existing projects, #163 then #156, #149, #152, #153, #164 (external database endpoint).

## 2026-12-29

The current feature list, taken from the Cloud docs and probed live, is `docs/parity-gap.md`. It replaces the
inventory of 2026-10-09 and sets the order of work.
