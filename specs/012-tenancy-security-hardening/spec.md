# Feature Specification: Tenancy & Security Hardening

**Tracking:** issues #133–#143 ("MK:" — lessons taken from a reference multi-tenant kit) · board <https://github.com/orgs/supabase-multitenant/projects/1>

**Feature Directory**: `specs/012-tenancy-security-hardening/`
**Created**: 2026-12-10
**Status**: Open. One adjacent piece exists: the system admin area (`src/lib/system-admin.ts`, `/admin`) is built with a DB-re-read role check. It has no second factor yet (#139).
**Authority**: `.specify/memory/constitution.md` (I. tenant isolation, IV. data safety), spec 004
**Input**: 11 issues from comparing our tenancy model with a reference kit. Each states "where we are" and acceptance criteria.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A forgotten permission check can't leak another tenant's rows (Priority: P1)

The tenancy rule is expressed once, in the control-plane database (functions plus row-level policies). A request handler that forgets to call `authz` still can't read another organization's data (#133). Database-level tests prove it (#141).

**Why this priority**: today isolation is only as good as every route remembering to check. One missed call is a silent leak (constitution I).

**Independent Test**: add a deliberately unguarded test route that selects projects. Querying as a member of org A returns 0 rows from org B.

**Acceptance Scenarios**:

1. **Given** RLS on organization-scoped tables, **When** a query runs with the caller's identity set, **Then** only their organizations' rows return.
2. **Given** a test seeding two orgs, **When** a cross-org read is attempted, **Then** the test fails if any row returns.
3. **Given** `Organization.ownerId` and the owner membership, **When** ownership changes, **Then** both move together, enforced by a constraint or a test.

---

### User Story 2 - Sensitive operations require a second factor (Priority: P1)

Any account can enrol a second factor. Deleting an organization, rotating keys, restoring over live data and entering the system admin area refuse a session without one (#135, #139).

**Why this priority**: these operations are irreversible or platform-wide.

**Independent Test**: with a first-factor-only session, `DELETE /api/organizations/[id]` returns a clear "step-up required" error. After step-up, it succeeds.

**Acceptance Scenarios**:

1. **Given** an enrolled second factor, **When** the user steps up, **Then** sensitive operations succeed for a bounded window.
2. **Given** the check is server-side, **When** the UI button is bypassed, **Then** the API still refuses.
3. **Given** a lost second factor, **When** recovery runs, **Then** it follows the documented recovery path.

---

### User Story 3 - Purpose-bound one-time codes (Priority: P2)

A code is bound to one purpose (confirm an email change, approve deleting a project that holds data), used once, short-lived, and stored hashed (#136).

**Independent Test**: redeeming a code for another purpose fails. Redeeming it twice fails the second time.

---

### User Story 4 - Invitations can be renewed and revoked, and are delivered by email (Priority: P2)

An owner extends a pending invitation without invalidating the link already sent, or revokes it immediately, and the action is audited (#137). Invitations and resets are emailed, and delivery failure is surfaced (#138, overlaps #155).

**Independent Test**: renew, and the old link still accepts exactly once. Revoke, and the link is refused at once with an audit entry.

---

### User Story 5 - Custom roles have a position in the hierarchy (Priority: P2)

A custom role carries a level that can sit between built-ins. One generic rule answers "may this actor act on that member?": owners may, owners can't be acted on, otherwise compare levels (#134).

**Independent Test**: a custom role ranked below admin can't change an admin's role.

---

### User Story 6 - Operators read the audit trail (Priority: P2)

Members with `audit:read` see their organization's recent activity, newest first, with actor, action, target and time, no secret values, and bounded or paginated (#142).

---

### User Story 7 - Plans mean something (Priority: P3)

Per-plan limits (projects per organization, paused projects) are defined in one place, enforced server-side, and visible before they're hit (#140).

---

### User Story 8 - One account concept for personal and team use (Priority: P3, deferred)

Signing up creates a personal account, and every project belongs to one. This removes the "project without organization" special case (#143). Deferred until the ownership work above is done.

---

### Edge Cases

- A system admin who is also an org owner: the two authorities stay separate. Neither implies the other.
- A step-up window expiring mid-operation: the operation fails cleanly, with no partial effect.
- A revoked invitation that has already been accepted: revocation doesn't remove the member. That's member removal.

## Verified isolation (2026-12-28, live)

Fixed and proven on the running panel (d7b0501, e30a36c, 8babd9c):

| Guarantee | How it was proven |
| --- | --- |
| The panel session stays on the panel host (`__Host-`, no `Domain`); sessions issued before are refused | cookie attributes; a token minted the old way gets 401, a control token 200 |
| A Studio host has its own sign-in: one-use ticket (30 s), one user, one project, never in a URL | replay, other-project and sign-out cases all refused; opened in headless Chrome |
| Studio needs access to the project and the `db:sql` permission | outsider and read-only role get 403 |
| Writes from another origin are refused | 403 from a project host, a Studio host and `null` |
| A project's public API host serves only the Supabase API | admin paths unrouted; REST, Auth and Storage answer |
| One project's keys do not work on another | anon and service key rejected by REST, Auth, Storage, meta |
| A user of another organization cannot reach a project through the panel API | 49 requests; only the panel's own domain setting readable |
| Edge functions cannot open another project's database, meta or Studio, or the panel or its database | connection probe from a test function |

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Organization scoping MUST be enforced by the database, not only by the application.
- **FR-002**: Destructive and platform-wide operations MUST require a second-factor session, checked server-side.
- **FR-003**: One-time codes MUST be purpose-bound, single-use, expiring and hashed.
- **FR-004**: Role comparisons MUST use one generic ordering rule, including for custom roles.
- **FR-005**: Audit entries MUST be readable by authorized members and MUST NOT expose secrets.
- **FR-006**: Plan limits MUST be defined once and enforced server-side.

### Key Entities

- **SecondFactor**: user, type, secret (encrypted), recovery codes (hashed).
- **OneTimeCode**: purpose, subject, hash, expiry, used-at.
- **CustomRole.level**: an orderable position.
- **PlanLimits**: plan → limits.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The database-level isolation tests fail on any cross-organization row.
- **SC-002**: 100% of designated sensitive routes refuse first-factor-only sessions.
- **SC-003**: The audit view renders for a busy organization in under 1 s.

## Assumptions

- The reference kit is study-only. No third-party code enters the repo.

## Notes

- Overlaps: #142 ≈ #159 (spec 011), #138 ≈ #155 (spec 011), #139 builds on spec 007.
