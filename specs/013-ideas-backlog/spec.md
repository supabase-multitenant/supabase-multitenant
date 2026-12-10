# Feature Specification: Ideas backlog

**Feature Directory**: `specs/013-ideas-backlog`
**Created**: 2026-12-10 (seeded from GitHub issues; see `specs/README.md`)
**Status**: parked. 5 open / 0 closed on GitHub when seeded.
**Authority**: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`.
**Input**: GitHub issues without a milestone. Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Goal

Ideas parked on GitHub with the `idea` label. Not approved work: promote one into its own spec after a decision.

## Issue ledger

| # | Issue | State | Priority | Labels |
|---|---|---|---|---|
| [#144](https://github.com/supabase-multitenant/supabase-multitenant/issues/144) | Per-project AI provider: bring your own key (Qwen, DeepSeek, Kimi, GLM) | open | P2 |  |
| [#63](https://github.com/supabase-multitenant/supabase-multitenant/issues/63) | Idea: per-project GitHub integration (agent-first schema deploy from repo) | open | P3 | idea |
| [#64](https://github.com/supabase-multitenant/supabase-multitenant/issues/64) | Idea: usage & billing metrics (egress, DB size, MAU, file storage) | open | P3 | idea |
| [#65](https://github.com/supabase-multitenant/supabase-multitenant/issues/65) | Idea: SSO (SAML/OIDC) per organization | open | P3 | idea, deferred |
| [#67](https://github.com/supabase-multitenant/supabase-multitenant/issues/67) | Idea: CLI to introspect orphan Docker resources (tagged volumes/networks/images) | open | P3 | idea |

## User Scenarios & Testing

One story per issue, open work first. Each issue's own acceptance test is the acceptance scenario.

### US1 - Per-project AI provider: bring your own key (Qwen, DeepSeek, Kimi, GLM) (P2) — [#144](https://github.com/supabase-multitenant/supabase-multitenant/issues/144), open

Users should be able to set their **own** AI API key — not only OpenAI or Anthropic, but the major
Chinese providers: **Qwen (DashScope), DeepSeek, Kimi (Moonshot), GLM (Zhipu)**.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US2 - Idea: per-project GitHub integration (agent-first schema deploy from repo) (P3) — [#63](https://github.com/supabase-multitenant/supabase-multitenant/issues/63), open

Connect a GitHub repo per project; deploy schema changes on push (as in the Supabase 'New project' screen).

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US3 - Idea: usage & billing metrics (egress, DB size, MAU, file storage) (P3) — [#64](https://github.com/supabase-multitenant/supabase-multitenant/issues/64), open

Track and display Free-plan usage (Egress 0/5GB, DB size 0/500MB, MAU 0/50,000, File storage 0/1GB).

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US4 - Idea: SSO (SAML/OIDC) per organization (P3) — [#65](https://github.com/supabase-multitenant/supabase-multitenant/issues/65), open

Organization-level SSO, mirroring Supabase's 'Continue with SSO'.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

### US5 - Idea: CLI to introspect orphan Docker resources (tagged volumes/networks/images) (P3) — [#67](https://github.com/supabase-multitenant/supabase-multitenant/issues/67), open

A helper to list/clean resources created by project stacks that were deleted out-of-band.

**Acceptance**:

_Not stated in the issue; settle it with `/speckit-clarify` before `plan.md`._

## Requirements

### Functional Requirements

- **FR-001**: The system MUST satisfy the acceptance test of #144 (Per-project AI provider: bring your own key (Qwen, DeepSeek, Kimi, GLM)).
- **FR-002**: The system MUST satisfy the acceptance test of #63 (Idea: per-project GitHub integration (agent-first schema deploy from repo)).
- **FR-003**: The system MUST satisfy the acceptance test of #64 (Idea: usage & billing metrics (egress, DB size, MAU, file storage)).
- **FR-004**: The system MUST satisfy the acceptance test of #65 (Idea: SSO (SAML/OIDC) per organization).
- **FR-005**: The system MUST satisfy the acceptance test of #67 (Idea: CLI to introspect orphan Docker resources (tagged volumes/networks/images)).

## Success Criteria

- **SC-001**: Every open issue in the ledger is closed on GitHub, each with its acceptance test passing.
- **SC-002**: `scripts/e2e-platform.py` stays green after every slice.

## Next steps

1. `/speckit-converge` (or a manual check) to mark stories that are already built and close their issues.
2. `/speckit-clarify` for stories with no acceptance test.
3. `/speckit-plan` → `plan.md`, then `/speckit-tasks` → `tasks.md` for the next slice only.
