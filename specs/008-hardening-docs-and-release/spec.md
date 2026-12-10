# Feature Specification: Hardening, docs and release

**Feature Directory**: `specs/008-hardening-docs-and-release`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: open. 8 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub milestone **Hardening, Docs & Release**. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Tests, docs, security review, release + template update.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#62](https://github.com/supabase-multitenant/supabase-multitenant/issues/62) | Security review: cookie domain, session fixation, CSRF, rate limiting, secret storage | open | P1 | security |
| [#113](https://github.com/supabase-multitenant/supabase-multitenant/issues/113) | Security: per-project secret files (docker/.env, .env.functions) are world-readable | open | P1 | security, platform |
| [#114](https://github.com/supabase-multitenant/supabase-multitenant/issues/114) | Bug: Auto Version Bump silently fails on fork-originated merges (403, no PAT_TOKEN) | open | P1 | bug, platform |
| [#71](https://github.com/supabase-multitenant/supabase-multitenant/issues/71) | Docs: setup, Auth.js providers, RBAC matrix, system DB | open | P2 | docs |
| [#72](https://github.com/supabase-multitenant/supabase-multitenant/issues/72) | E2E test: register -> org -> project -> Studio via gateway | open | P2 | docs |
| [#73](https://github.com/supabase-multitenant/supabase-multitenant/issues/73) | Release: version bump, CHANGELOG, Docker Hub + GHCR, Coolify template update | open | P2 | docs |
| [#115](https://github.com/supabase-multitenant/supabase-multitenant/issues/115) | Coolify template: panel URL env vars hardcode localhost instead of ${SERVICE_FQDN_PANEL} | open | P2 | docs, platform |
| [#116](https://github.com/supabase-multitenant/supabase-multitenant/issues/116) | Edge-function secrets: value quoting, missing-compose handling, non-transactional write | open | P2 | enhancement, tech-debt |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Security review: cookie domain, session fixation, CSRF, rate limiting, secret storage (P1) — [#62](https://github.com/supabase-multitenant/supabase-multitenant/issues/62), open

**Acceptance**:

- Findings filed as issues; high-severity items fixed before release.

### US2 - Security: per-project secret files (docker/.env, .env.functions) are world-readable (P1) — [#113](https://github.com/supabase-multitenant/supabase-multitenant/issues/113), open

Per-project secret files are written world-readable on the host.

`src/lib/project.ts` writes both files with plain `fs.writeFile` and no `mode`:

- `docker/.env` — `updateProjectEnvVars`, `createProject` (contains `POSTGRES_PASSWORD`,
  `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, dashboard credentials)
- `docker/.env.functions` — `updateFunctionSecrets` (from #112)

Default `fs.writeFile` mode is `0666 & ~umask` → `0644` in practice, while the containing
`/data/projects/<slug>/docker/` directories are `0755` and root-owned. Verified on the host:

```
drwxr-xr-x 6 root root /data/projects/playgroundsb1-1788963289601/docker
```

So every secret in those files is readable by any local user or any container that can see
`/data`. This is a multi-tenant secret-storage path, so the blast radius is every project's
keys on the box.

**Acceptance**:

- `stat -c '%a' /data/projects/<slug>/docker/.env*` returns `600` for a project created after
  the fix, and for a pre-existing project after the backfill.
- A unit test asserting the mode passed to `fs.writeFile`.

### US3 - Bug: Auto Version Bump silently fails on fork-originated merges (403, no PAT_TOKEN) (P1) — [#114](https://github.com/supabase-multitenant/supabase-multitenant/issues/114), open

`Auto Version Bump` cannot push for a merge whose PR came from a fork, so the version is never
bumped and the release is silently lost.

Observed on the merge of #112 (`feature/edge-function-secrets`, opened from a contributor fork):

```
NEW_VERSION: 1.1.0
remote: Permission to supabase-multitenant/supabase-multitenant.git denied to github-actions[bot].
fatal: unable to access '…': The requested URL returned error: 403
##[error]Process completed with exit code 128.
```

The workflow computed the correct version, then failed at `Push Changes`.

**Acceptance**:

Merge a PR from a fork; the merged commit is followed by a bot commit bumping
`package.json` **and** `package-lock.json`, and no failing `Auto Version Bump` run.

### US4 - Docs: setup, Auth.js providers, RBAC matrix, system DB (P2) — [#71](https://github.com/supabase-multitenant/supabase-multitenant/issues/71), open

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US5 - E2E test: register -> org -> project -> Studio via gateway (P2) — [#72](https://github.com/supabase-multitenant/supabase-multitenant/issues/72), open

**Acceptance**:

- A scripted end-to-end run proving the full path in CI or locally.

### US6 - Release: version bump, CHANGELOG, Docker Hub + GHCR, Coolify template update (P2) — [#73](https://github.com/supabase-multitenant/supabase-multitenant/issues/73), open

**Acceptance**:

- New image published; one-click template pulls it; CHANGELOG entry.

### US7 - Coolify template: panel URL env vars hardcode localhost instead of ${SERVICE_FQDN_PANEL} (P2) — [#115](https://github.com/supabase-multitenant/supabase-multitenant/issues/115), open

The one-click Coolify template hardcodes container-internal URLs instead of the public domain
Coolify assigns, so a user's fresh deploy gets a panel that believes it lives on `localhost`.

`deploy/coolify/supabase-multitenant.yml`:

```yaml
NEXTAUTH_URL: http://localhost:3000
APP_URL: http://localhost:3000
```

The root `docker-compose.yml` (the Coolify `dockercompose` build-pack source) has the same lines.

Coolify substitutes magic variables into **both env and labels** on the *service-template* path,
so the public FQDN really is available as `${SERVICE_FQDN_PANEL}` — the template just isn't using
it. The docs already tell users to set the domain by hand on the manual-compose path
(`deploy/coolify/README.md`), which is exactly the friction a one-click template is supposed to
remove.

**Acceptance**:

Deploy the template as a one-click **service** on a clean Coolify; sign in; the redirect after
login lands on the public https domain.

### US8 - Edge-function secrets: value quoting, missing-compose handling, non-transactional write (P2) — [#116](https://github.com/supabase-multitenant/supabase-multitenant/issues/116), open

Three non-blocking notes raised while reviewing #112 (per-project edge-function secrets), none of
which should hold up that PR. Grouping them so they are not lost.

**Acceptance**:

- Unit tests covering the value cases in (1).
- (2) returns a clear error, not a 500, when the compose is absent.
- (3) either wrapped in a transaction or documented as an accepted limitation.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #62 (Security review: cookie domain, session fixation, CSRF, rate limiting, secret storage).
- **FR-002**: The system MUST satisfy the acceptance test of #113 (Security: per-project secret files (docker/.env, .env.functions) are world-readable).
- **FR-003**: The system MUST satisfy the acceptance test of #114 (Bug: Auto Version Bump silently fails on fork-originated merges (403, no PAT_TOKEN)).
- **FR-004**: The system MUST satisfy the acceptance test of #71 (Docs: setup, Auth.js providers, RBAC matrix, system DB).
- **FR-005**: The system MUST satisfy the acceptance test of #72 (E2E test: register -> org -> project -> Studio via gateway).
- **FR-006**: The system MUST satisfy the acceptance test of #73 (Release: version bump, CHANGELOG, Docker Hub + GHCR, Coolify template update).
- **FR-007**: The system MUST satisfy the acceptance test of #115 (Coolify template: panel URL env vars hardcode localhost instead of ${SERVICE_FQDN_PANEL}).
- **FR-008**: The system MUST satisfy the acceptance test of #116 (Edge-function secrets: value quoting, missing-compose handling, non-transactional write).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
