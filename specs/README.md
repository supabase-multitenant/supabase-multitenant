# specs/ — Spec-Driven Development for Supabase Multitenant

| Method | What it owns here | When to use it |
| --- | --- | --- |
| [GitHub Spec Kit](https://github.com/github/spec-kit) | per-milestone `spec.md` / `plan.md` / `tasks.md` / `research.md` | After a decision is made and a slice can be specified |
| Wayfinding | `000-wayfinding/map.md` + decision tickets in `000-wayfinding/issues/` | When the way is still foggy; tickets decide, they do not build |
| ADRs | `docs/adr/NNNN-*.md` | Architecture decisions that outlive one milestone |

Governing policy: [`.specify/memory/constitution.md`](../.specify/memory/constitution.md).
Gap inventory vs Supabase Cloud: [`docs/parity-gap.md`](../docs/parity-gap.md).
Board: <https://github.com/orgs/supabase-multitenant/projects/1>.

## Layout

One directory per GitHub milestone, plus ledgers for issues that have no milestone.

```text
specs/
  README.md
  000-wayfinding/                         destination, decisions, open questions
  001-tech-debt-and-platform-bugs/        standing ledger (no milestone)
  002-foundations-and-decisions/          milestone 1 · Foundations & Decisions
  003-authjs-integration/                 milestone 2 · Auth.js Integration
  004-users-roles-rbac/                   milestone 3 · Users, Roles & RBAC
  005-system-db-and-registry/             milestone 4 · System DB & Registry
  006-supabase-like-ux/                   milestone 5 · Supabase-like UX
  007-admin-overview-and-settings/        milestone 6 · Admin Overview & Settings
  008-hardening-docs-and-release/         milestone 7 · Hardening, Docs & Release
  009-cloud-to-self-hosted-migration/     milestone 8 · Cloud to self-hosted migration & app hosting
  010-shared-infrastructure-plane/        milestone 9 · Shared infrastructure plane (ADR-0003)
  011-supabase-cloud-parity/              P0–P3 parity issues (#145–#160, docs/parity-gap.md)
  012-tenancy-security-hardening/         "MK:" security-review issues (#133–#143)
  013-ideas-backlog/                      parked ideas; promote to a spec after a decision
    spec.md      what / why     (Spec Kit specify)
    plan.md      how            (Spec Kit plan)
    tasks.md     ordered work   (Spec Kit tasks)
    research.md  facts a plan waits on
```

## How these specs were seeded

On 2026-12-10 one `spec.md` was written per milestone from all 135 GitHub issues, open and closed. Every issue is covered. Related issues are grouped into user stories, each with *Why this priority*, an *Independent Test* and Given/When/Then acceptance scenarios, and each story cites its issue numbers.

Each spec's **Status** line records the state of the **code** (checked against `src/`, `prisma/schema.prisma` and `git log`), not just GitHub. Many issues in milestones 2–7 and in the parity list are built but still open on GitHub. Those stories are marked *built* or *built, needs closing*. Close them with evidence before planning new work. `/speckit-converge` does that check per spec.

A spec is a draft until its open questions are answered (`/speckit-clarify`). Nothing here is approved just because it's written down.

## Agent commands

Spec Kit skills live in `.claude/skills/speckit-*`. The usual order for one milestone:

1. Read the constitution and the relevant ADR.
2. `/speckit-converge` on seeded specs to separate built work from open work.
3. `/speckit-clarify` → `/speckit-plan` → `plan.md` (+ `research.md`).
4. `/speckit-tasks` → `tasks.md`.
5. `/speckit-implement` only for the current slice; `scripts/e2e-platform.py` stays green.

## Tracker split

- **GitHub Issues** stay the source of truth for individual work items and their status. Specs link to them; they don't replace them.
- **Specs** group issues into a milestone-level what/why/how.
- **Decisions** go into `docs/adr/` (architecture) or `000-wayfinding/issues/` (open questions).
- When an issue closes, update the ledger row in its spec.
