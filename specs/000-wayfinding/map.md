# Wayfinder map: Supabase Multitenant

**Board:** https://github.com/orgs/supabase-multitenant/projects/1

## Destination

A self-hosted alternative to Supabase Cloud, production-stable on a single node (Coolify on z370n):
- one control-plane panel for organizations, projects and members;
- per-project isolated Postgres behind a shared infrastructure plane;
- enough Cloud parity (auth providers, email, backups, storage, functions, logs, domains) that real projects can move off Supabase Cloud and stay off.

## Notes

- Always read: `.specify/memory/constitution.md`, `docs/adr/`, `docs/parity-gap.md`, `docs/project-birth.md`, `docs/backups.md`, `docs/TESTING.md`.
- Regression gate: `scripts/e2e-platform.py`. Migration rehearsal: `scripts/migration-dry-run.py` (synthetic data only).
- Refer to issues as `#NNN`, linked.

## Decisions so far

- [ADR-0001: Auth.js v5 + Prisma adapter](../../docs/adr/0001-authjs.md) replaces the bespoke session auth (spec 003).
- [ADR-0002: system DB topology](../../docs/adr/0002-system-db.md): control plane vs the provisioned system DB (spec 005).
- [ADR-0003: shared infrastructure plane](../../docs/adr/0003-shared-infrastructure-plane.md): one gateway/pooler/dashboard, per-tenant databases, slim per-project compose (spec 010).
- **Trial move first** (owner, 2026-12): before any real Supabase-Cloud-to-self-hosted migration (webboxes.ai, all0e), prove the mechanics on synthetic data. Done with `scripts/migration-dry-run.py`. The real move is still waiting on the owner (spec 009).
- Destructive actions on production data (for example deleting the ghost project rows in #161) need the owner's direct approval in the working session. A relayed approval is not enough.

## Order of work (current)

1. **011 Supabase Cloud parity**, P1 items: OAuth providers (#146), auth email (#147), service opt-in for existing projects (#148), backups UI (#150).
2. **009 Migration**: verification harness (#97), cutover runbook (#98), then the All0e dry run (#99) once the owner approves.
3. **010 Shared plane**, phases 1–6.
4. **001 ledger**: ghost project rows (#161) and storage upload InvalidKey (#163).
5. Converge the specs for milestones 1–6 (002–007) and close what's already built.

## Not yet decided

- How to add a stripped optional service back to an **existing** project's compose (#162 follow-up / #148).
- Root cause of the storage `InvalidKey ... must be a relative path` error (#163).
- Prisma Migrate vs `db push` for production schema changes (#75, #78).
- Whether personal and team tenancy share one account concept (#143, deferred).

## Out of scope

- Multi-node or HA clustering.
- Billing and payments (#140 entitlements are limits, not invoicing).
