# Feature Specification: Tech debt and platform bugs (standing ledger)

**Feature Directory**: `specs/001-tech-debt-and-platform-bugs`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: standing ledger; never 'done'. 8 open / 3 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub issues without a milestone. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Standing ledger for framework upgrades, schema-migration safety, deploy-pipeline faults and runtime bugs that belong to no single milestone.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#66](https://github.com/supabase-multitenant/supabase-multitenant/issues/66) | Bug: realtime container healthcheck reports unhealthy | open | P1 | bug |
| [#75](https://github.com/supabase-multitenant/supabase-multitenant/issues/75) | Bug: prisma db push crash-loops the panel when adding required columns to a non-empty table | open | P1 | bug, tech-debt |
| [#106](https://github.com/supabase-multitenant/supabase-multitenant/issues/106) | Bug: Coolify manual webhook answers 200 on a missing/invalid token, so pushes silently stop deploying | open | P1 | bug, platform |
| [#161](https://github.com/supabase-multitenant/supabase-multitenant/issues/161) | P1: project status disagrees with reality — ghost active projects, one unhealthy rest | open | P1 |  |
| [#163](https://github.com/supabase-multitenant/supabase-multitenant/issues/163) | P1: shared gateway's local-file storage backend rejects every upload (InvalidKey, 'must be a relative path') | open | P1 | bug, storage |
| [#74](https://github.com/supabase-multitenant/supabase-multitenant/issues/74) | Technical debt: upgrade Next.js 15 -> 16 (v16.3.4) | open | P2 | tech-debt, nextjs |
| [#108](https://github.com/supabase-multitenant/supabase-multitenant/issues/108) | Panel: deploy gap (Traefik re-discovery) + no audit log viewer | open | P2 | rbac, platform |
| [#78](https://github.com/supabase-multitenant/supabase-multitenant/issues/78) | Idea: adopt Prisma Migrate (replace db push) with an explicit deploy migration step | open | P3 | idea, tech-debt |
| [#77](https://github.com/supabase-multitenant/supabase-multitenant/issues/77) | Bug: Auth.js callback redirect resolves to http://localhost:3000 behind the proxy | closed | P1 | bug, auth |
| [#104](https://github.com/supabase-multitenant/supabase-multitenant/issues/104) | Bug: the API gateway container is named `supabase-envoy` without the project slug (multi-tenant collision) | closed | P1 | bug |
| [#105](https://github.com/supabase-multitenant/supabase-multitenant/issues/105) | Bug: app middleware treats `supabase.auth.getUser()` failure as "logged out" — an unreachable backend takes down every page | closed | P1 | bug, migration |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Bug: realtime container healthcheck reports unhealthy (P1) — [#66](https://github.com/supabase-multitenant/supabase-multitenant/issues/66), open

Observed on playgroundSB1: the `realtime` service runs but its Docker healthcheck loops unhealthy. Investigate the healthcheck command/port.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US2 - Bug: prisma db push crash-loops the panel when adding required columns to a non-empty table (P1) — [#75](https://github.com/supabase-multitenant/supabase-multitenant/issues/75), open

Deploying the Auth.js schema change took the panel down in a crash-loop. The entrypoint runs
`prisma db push --accept-data-loss --skip-generate`, which **refuses** to add a *required*
column to a table that already has rows:

```
⚠️ We found changes that cannot be executed:
  • Added the required column `expires` to the `sessions` table without a default value.
    There are 11 rows in this table, it is not possible to execute this step.
  • Added the required column `sessionToken` to the `sessions` table without a default value.
```

`--accept-data-loss` does **not** cover this case; only `--force-reset` does, which would drop
the entire database (users, projects) — unacceptable.

**Acceptance**:

- A schema change that adds a required column deploys without manual DB surgery and without
  `--force-reset`.

### US3 - Bug: Coolify manual webhook answers 200 on a missing/invalid token, so pushes silently stop deploying (P1) — [#106](https://github.com/supabase-multitenant/supabase-multitenant/issues/106), open

`all0e.com` stopped auto-deploying on push. Every push looked fine: GitLab recorded the webhook
delivery as **HTTP 200 / `alert_status: executable`**, but no build was ever queued. The live
container stayed on commit `13d2fa48` while `main` moved on.

**Acceptance**:

- A missing/invalid token yields a 4xx/5xx so the git host records the delivery as failed.
- A rejected webhook raises a visible notification.
- Apps whose webhook is silently stale are flagged.

### US4 - P1: project status disagrees with reality — ghost active projects, one unhealthy rest (P1) — [#161](https://github.com/supabase-multitenant/supabase-multitenant/issues/161), open

Nothing reconciles status against reality; `/progress` measures it per project but nothing flags a project that `/progress` says is down.

**Acceptance**:

Open `/dashboard`: a project whose containers are gone shows as such (not "active"), and every project listed as running has a healthy `rest` and answers on its host. `docker ps` shows no unhealthy tenant container.

### US5 - P1: shared gateway's local-file storage backend rejects every upload (InvalidKey, 'must be a relative path') (P1) — [#163](https://github.com/supabase-multitenant/supabase-multitenant/issues/163), open

Found by the trial-move dry run (#90-class work), independent of the migration/backup code. Reproduces on ANY project with storage enabled, with or without any restore involved:

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US6 - Technical debt: upgrade Next.js 15 -> 16 (v16.3.4) (P2) — [#74](https://github.com/supabase-multitenant/supabase-multitenant/issues/74), open

This project was inherited on **Next.js 15.5.9** (React 19, Turbopack builds).
Upgrade to the latest **Next.js 16** — target `v16.3.4`
(https://github.com/vercel/next.js/releases/tag/v16.3.4).

**Acceptance**:

- `package.json` on Next 16.x; `tsc --noEmit` + tests + build green
- Coolify image rebuilds and the panel + one project deploy healthy
- CHANGELOG entry

### US7 - Panel: deploy gap (Traefik re-discovery) + no audit log viewer (P2) — [#108](https://github.com/supabase-multitenant/supabase-multitenant/issues/108), open

Two gaps surfaced while building phase 0 RBAC.

**Acceptance**:

- A deploy causes no gap in panel availability (sample throughout a deploy).
- An owner can see recent access-control changes in the UI.

### US8 - Idea: adopt Prisma Migrate (replace db push) with an explicit deploy migration step (P3) — [#78](https://github.com/supabase-multitenant/supabase-multitenant/issues/78), open

`prisma db push` is fine for dev but is the root cause of the crash-loop in the db-push
bug above. Introduce versioned migrations (`prisma migrate deploy`) executed as a
pre-start/deploy step, with a documented rollback story. Keeps prod and dev schema history
auditable.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US9 - Bug: Auth.js callback redirect resolves to http://localhost:3000 behind the proxy (P1) — [#77](https://github.com/supabase-multitenant/supabase-multitenant/issues/77), done (closed)

POSTing to `/api/auth/callback/credentials` over HTTPS returned
`302 Location: http://localhost:3000/` instead of the public host. The browser flow is
unaffected (the login page uses `signIn(..., { redirect: false })`), but any
redirect-based OAuth callback will bounce users to localhost.

**Acceptance**:

- Callback redirects use the public hostname.

### US10 - Bug: the API gateway container is named `supabase-envoy` without the project slug (multi-tenant collision) (P1) — [#104](https://github.com/supabase-multitenant/supabase-multitenant/issues/104), done (closed)

```
supabase-envoy   envoyproxy/envoy:v1.39.1   10.0.2.1:17601->8000/tcp
```

**Acceptance**:

- The gateway container is named `${slug}-envoy` (or `${slug}-api-gw`) like every other service.
- `containerMappings` covers the gateway; a test asserts every service in the rendered compose
  is slug-prefixed.
- Two projects can run concurrently without name collisions.

### US11 - Bug: app middleware treats `supabase.auth.getUser()` failure as "logged out" — an unreachable backend takes down every page (P1) — [#105](https://github.com/supabase-multitenant/supabase-multitenant/issues/105), done (closed)

Found while diagnosing **all0e.com** outage on 2026-09-10. The site returned **200** for public
pages while its Supabase backend was paused (`544 DatabaseTimeout`), yet the app appeared dead.

**Acceptance**:

- With the backend unreachable, public pages still render 200 and do **not** redirect to `/`.
- Protected routes show an explicit "auth temporarily unavailable" state instead of pretending
  the user is signed out.
- No `fetch failed` produces a 500.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #66 (Bug: realtime container healthcheck reports unhealthy).
- **FR-002**: The system MUST satisfy the acceptance test of #75 (Bug: prisma db push crash-loops the panel when adding required columns to a non-empty table).
- **FR-003**: The system MUST satisfy the acceptance test of #106 (Bug: Coolify manual webhook answers 200 on a missing/invalid token, so pushes silently stop deploying).
- **FR-004**: The system MUST satisfy the acceptance test of #161 (P1: project status disagrees with reality — ghost active projects, one unhealthy rest).
- **FR-005**: The system MUST satisfy the acceptance test of #163 (P1: shared gateway's local-file storage backend rejects every upload (InvalidKey, 'must be a relative path')).
- **FR-006**: The system MUST satisfy the acceptance test of #74 (Technical debt: upgrade Next.js 15 -> 16 (v16.3.4)).
- **FR-007**: The system MUST satisfy the acceptance test of #108 (Panel: deploy gap (Traefik re-discovery) + no audit log viewer).
- **FR-008**: The system MUST satisfy the acceptance test of #78 (Idea: adopt Prisma Migrate (replace db push) with an explicit deploy migration step).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
