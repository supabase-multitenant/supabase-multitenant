# Feature Specification: Users, Roles & RBAC

**Tracking:** milestone 3 — <https://github.com/supabase-multitenant/supabase-multitenant/milestone/3>

**Feature Directory**: `specs/004-users-roles-rbac/`
**Created**: 2026-12-10
**Status**: 7 of 9 issues closed. Still open: invitation acceptance by email (#38: the invitation flow is built in `c06dde9`, but delivery is a copy-the-link step) and server-side session revocation (#76: there's no `sessionVersion` in the schema yet).
**Authority**: `.specify/memory/constitution.md` (I. tenant isolation), ADR-0001
**Input**: Milestone description: "owner/admin/member enforced on every route; team + invites UI." Issues #33–#40, #76.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every mutating route enforces the caller's organization role (Priority: P1) — done

A `viewer` or `developer` who tries an action their role doesn't permit, such as deleting a project, gets 403. The check is the same everywhere (#33–#35, #40).

**Why this priority**: tenant isolation is the product (constitution I). One unguarded route leaks another tenant's data.

**Independent Test**: the table-driven RBAC matrix test covers every role and every action, and passes.

**Acceptance Scenarios**:

1. **Given** the roles `viewer < developer < admin < owner` and the permission matrix in `src/lib/authz.ts`, **When** a route is called, **Then** `requirePermission` allows or denies according to the matrix.
2. **Given** a `developer`, **When** they create a project in an organization where that isn't permitted, **Then** the API returns 403 (verified live).

---

### User Story 2 - Owners manage their team (Priority: P1) — done

An owner sees the organization's members, changes roles, removes members and invites new ones from a Supabase-like Team page (#36, #37). Every change is audited (#39).

**Why this priority**: without it, any change to access needs SQL on the control-plane DB.

**Independent Test**: as an owner, change a member's role in `/org/[orgId]/team`. The change persists and an `audit_logs` row records actor, action and target.

**Acceptance Scenarios**:

1. **Given** an owner, **When** they change a member's role, **Then** it persists and is audited.
2. **Given** an admin, **When** they try to promote someone to owner or demote the owner, **Then** they're refused. Only the owner can change ownership.

---

### User Story 3 - An invited teammate joins without anyone copying links by hand (Priority: P1)

An owner invites a teammate by email. The teammate receives the email, opens the link, signs up or signs in, and becomes a member with the invited role (#38).

**Why this priority**: invitations are built (hashed, single-use, email-bound, expiring tokens; registration is invite-gated in `1ea246e`), but the invite URL comes back in the API response and has to be passed on by hand. Email delivery depends on the panel's mail transport (#138, #155).

**Independent Test**: with SMTP configured, invite an address, pull the email from a test inbox, follow the link, and assert a `organization_members` row with the invited role.

**Acceptance Scenarios**:

1. **Given** SMTP is configured, **When** an owner invites `a@example.com`, **Then** an email arrives at that address and the API doesn't return the raw link.
2. **Given** an invitation that was already accepted, **When** the link is used again, **Then** it's refused.
3. **Given** no SMTP is configured, **When** an owner invites someone, **Then** the current copy-link behaviour remains, so local development still works.

---

### User Story 4 - Signing out everywhere actually signs out everywhere (Priority: P2)

When a user's password or role changes, or they choose "sign out everywhere", every session they already hold stops working within one refresh (#76).

**Why this priority**: JWT sessions are stateless. Today a demoted or compromised account keeps working until its token expires (up to 24h). System-admin authority is already re-read from the DB, but organization roles and the session itself are not.

**Independent Test**: sign in twice and bump `sessionVersion`. Both tokens are rejected on their next request.

**Acceptance Scenarios**:

1. **Given** `User.sessionVersion` is embedded in the JWT, **When** it's bumped, **Then** tokens carrying the old version are rejected.
2. **Given** a password change, **When** it completes, **Then** `sessionVersion` is bumped automatically.

---

### Edge Cases

- An owner removing themselves: refused unless ownership is transferred first.
- A custom role with no level acting on a higher member. This is #134 in spec 012.
- An invitation to an address that already has an account: it attaches to that account and doesn't create a duplicate.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every mutating organization- or project-scoped route MUST call the shared authorization helpers in `src/lib/authz.ts`.
- **FR-002**: Role and membership changes, invitations, removals and project deletions MUST write an audit entry.
- **FR-003**: Invitations MUST be single-use, email-bound and expiring, and MUST be stored hashed.
- **FR-004**: When a mail transport is configured, invitations MUST be delivered by email.
- **FR-005**: Sessions MUST be revocable server-side through a version counter.

### Key Entities

- **OrganizationMember**: user × organization × role (`viewer | developer | admin | owner`, or a custom role).
- **CustomRole**: a named permission set scoped to an organization.
- **Invitation**: hashed token, email, role, expiry, accepted-at.
- **AuditLog**: actor, action, target, time, organization.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The RBAC matrix test covers 100% of role × action cells.
- **SC-002**: An invitation reaches the invitee's inbox, and acceptance creates the membership. Checked end to end.
- **SC-003**: Bumping `sessionVersion` invalidates existing tokens within one request.

## Assumptions

- The role names changed from the milestone's "owner/admin/member" to `viewer/developer/admin/owner` plus custom roles. The code is the source of truth.

## Notes

- Closed: #33, #34, #35, #36, #37, #39, #40.
- The audit log is written but has no viewer. That's #142 / #159 (spec 011/012).
