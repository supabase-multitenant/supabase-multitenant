# Feature Specification: Foundations & Decisions

**Tracking:** milestone 1 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/1>

**Feature Directory**: `specs/002-foundations-and-decisions/`
**Created**: 2026-12-10
**Status**: Mostly done in practice. ADR-0001 and ADR-0003 are Accepted. ADR-0002 is still *Proposed* and needs the owner's sign-off. All four issues are still open on GitHub.
**Authority**: `.specify/memory/constitution.md`
**Input**: Milestone description: "ADRs and an Auth.js v5 spike proven on this stack." Issues #21, #68, #69, #70.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Architecture decisions are written before they are built (Priority: P1)

A maintainer or agent about to change auth, the system database or the infrastructure plane finds the governing decision in `docs/adr/`, with its context, options and consequences, before writing code.

**Why this priority**: every later milestone (Auth.js, system DB, shared plane) rests on one of these decisions. Undocumented decisions get re-litigated by every new agent.

**Independent Test**: for each of auth, system DB and shared plane, `docs/adr/` holds an ADR with a status line. An Accepted ADR names the issue that implemented it.

**Acceptance Scenarios**:

1. **Given** ADR-0001 (Auth.js v5 + Prisma adapter, #68), **When** a reader checks the code, **Then** `src/auth.ts` implements it, with the JWT strategy chosen in the spike.
2. **Given** ADR-0002 (system DB topology, #69) is *Proposed*, **When** the owner signs off on option A or C, **Then** its status becomes Accepted and spec 005 plans against it.
3. **Given** ADR-0003 (shared plane), **When** a reader opens it, **Then** it links the plan and spec 010.

---

### User Story 2 - The auth stack is proven before migrating (Priority: P1)

Before replacing the bespoke session system, a spike proves Auth.js v5 works on Next 15.5, React 19 and Prisma 6 with Credentials and GitHub (#21).

**Why this priority**: it de-risks milestone 2. A breaking framework incompatibility found mid-migration would have taken the panel down.

**Independent Test**: sign in and out locally with credentials, read the session server-side via `auth()`, and complete a GitHub callback.

**Acceptance Scenarios**:

1. **Given** the spike branch, **When** a user signs in with credentials, **Then** `auth()` returns the user server-side with no React 19 or Next 15 breakage.
2. **Given** the spike's findings, **When** ADR-0001 is written, **Then** it records the session-strategy decision: JWT, because Credentials doesn't support database sessions.

---

### User Story 3 - Repo conventions are explicit (Priority: P2)

A contributor knows the labels, milestones, branch naming (`feat/|fix/|chore/`), the CHANGELOG rule and the PR template with its verification checklist (#70).

**Why this priority**: it keeps multi-agent work reviewable. It's cheap and mostly already in place.

**Independent Test**: `.github/pull_request_template.md`, `CHANGELOG.md` and the label set exist. `CONTRIBUTING` or the README documents the branch and commit conventions.

**Acceptance Scenarios**:

1. **Given** a new PR, **When** it's opened, **Then** the template asks for the verification evidence: `tsc`, `vitest`, and `scripts/e2e-platform.py` where relevant.

---

### Edge Cases

- A decision that is reversed later gets a new ADR that supersedes the old one. The old ADR is never edited in place.
- An ADR left in *Proposed* for months (ADR-0002) blocks its milestone. The map lists it under "Not yet decided".

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every architecture-level choice MUST have an ADR in `docs/adr/NNNN-*.md` with a Status, Date and Issue.
- **FR-002**: An ADR's status MUST be one of Proposed, Accepted or Superseded. Accepting one that needs the owner requires the owner's sign-off.
- **FR-003**: The PR template MUST include the verification checklist.

### Key Entities

- **ADR**: a decision record with context, options, decision, consequences, status and the issue it came from.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: ADR-0001, 0002 and 0003 all have status Accepted, or a superseding ADR.
- **SC-002**: Issues #21, #68, #69 and #70 are closed with links to the commit or ADR that satisfies each.

## Assumptions

- The Auth.js spike's results live in ADR-0001 and the production `src/auth.ts`. No separate spike branch has to survive.

## Notes

- Current state (verified 2026-12-10): `docs/adr/0001-authjs.md` is Accepted, `0002-system-db.md` is Proposed and needs the owner's sign-off, and `0003-shared-infrastructure-plane.md` is Accepted. `.github/pull_request_template.md` and `CHANGELOG.md` exist.
- Next step: close #21, #68 and #70 with evidence, and ask the owner to decide ADR-0002 (#69).
