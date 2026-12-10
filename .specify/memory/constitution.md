# Supabase Multitenant Constitution

This constitution governs every spec, plan and task in this repository. If a later document conflicts with it, this file wins until it is deliberately amended.

## Core Principles

### I. Tenant isolation is the product

Every project has its own Postgres, its own JWT secret and its own keys. Shared infrastructure (gateway, pooler, dashboard) may be shared only where ADR-0003 says so, and only with a tested isolation invariant. A change that could let one tenant read, route to or break another tenant needs a test that proves it can't.

### II. One tenant's failure never takes down the others

Platform-wide operations (gateway sync, registry sync, backups, health checks) isolate failures per tenant: log the failing tenant, skip it, and carry on with the rest. Never make the whole platform's routing depend on the slowest or most broken project.

### III. Cloud parity, verified rather than assumed

Supabase Cloud is the reference product. A gap is closed only when its acceptance test passes against the running deployment, not when the code exists. `docs/parity-gap.md` records only verified parity.

### IV. Data safety before convenience

Backups must restore end users (`auth`), storage metadata and grants, not just `public`. Restores replay data without replaying platform-managed DDL. Any destructive or hard-to-reverse action on production data needs a verified backup first, plus the owner's direct approval in the working session. A relayed approval doesn't count.

### V. Regression gate on every change

`scripts/e2e-platform.py` must stay green after every change that's deployed. New platform capabilities add steps to it. Unit tests cover pure logic (restore filters, compose slimming, gateway config); the harness covers integration.

## Delivery constraints

- Stack: Next.js 15 + Auth.js v5 + Prisma 6 control plane; upstream Supabase images per project, pinned (#102).
- Deploy: Coolify on a single node. A push does not deploy by itself; trigger the deploy explicitly and verify after it.
- Small, reviewable commits on `main`, each referencing its issue (`#NNN`).
- Secrets never go into the repo, chat logs or issue text. Per-project secret files are not world-readable (#113).

## Development workflow

1. Work is tracked as GitHub issues. Specs in `specs/NNN-*` group them per milestone.
2. Architecture decisions go into `docs/adr/` before implementation.
3. Spec Kit flow per slice: converge → clarify → plan → tasks → implement.
4. Close the issue only after its acceptance test passes on the deployed system, then update the spec's ledger.

## Governance

Amend this file in a dedicated commit that explains the change. Plans and reviews check compliance with these principles, and any exception is written down in the plan with its reason.

**Version**: 1.0.0 | **Ratified**: 2026-12-10 | **Last Amended**: 2026-12-10
