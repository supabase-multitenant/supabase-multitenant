# Feature Specification: Ideas Backlog

**Tracking:** issues labelled `idea` without a milestone — #63, #64, #65, #67, #144

**Feature Directory**: `specs/013-ideas-backlog/`
**Created**: 2026-12-10
**Status**: Parked. Not approved work. An idea gets its own `specs/NNN-*` after a decision (wayfinding map). Exception: #144 phase 1 (bring your own AI key for Studio's assistant) is built (`0d15fd3`).
**Authority**: `.specify/memory/constitution.md`, `specs/000-wayfinding/map.md`
**Input**: Issues #63, #64, #65, #67, #144.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Bring your own AI provider key (Priority: P2) — phase 1 built

A project owner sets their own key for OpenAI, Anthropic, or major Chinese providers (Qwen/DashScope, DeepSeek, Kimi/Moonshot, GLM/Zhipu). Studio's built-in assistant uses it (#144).

**Why this priority**: an owner request. Phase 1 needed no new infrastructure.

**Independent Test**: set a key for a project and open Studio. The assistant answers using that provider. No other project sees the key.

**Acceptance Scenarios**:

1. **Given** a key set for project A, **When** project B's Studio opens, **Then** B's assistant isn't configured with A's key.
2. **Given** a non-OpenAI provider, **When** Studio calls its OpenAI-shaped API, **Then** a translation layer (phase 2) routes the call, or the provider is marked unsupported.

---

### User Story 2 - Deploy schema from a GitHub repo per project (Priority: P3, idea)

Connect a repo per project, and migrations deploy on push. This is agent-first schema management (#63).

---

### User Story 3 - Usage and plan metrics (Priority: P3, idea)

Egress, database size, MAU and file storage against plan limits (#64). Measured usage exists in #154, and limits are #140.

---

### User Story 4 - SSO per organization (Priority: P3, idea, deferred)

SAML/OIDC sign-in per organization (#65).

---

### User Story 5 - Find orphaned Docker resources (Priority: P3, idea)

A CLI listing volumes, networks and images left behind by projects deleted out-of-band, with an opt-in cleanup (#67).

---

### Edge Cases

- An idea that overlaps a parity gap is merged into spec 011 rather than duplicated.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: No idea is implemented without first being promoted to its own spec.
- **FR-002**: Per-project secrets (AI keys) MUST follow the same secret-file rules as other tenant secrets (spec 008, #113).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Each idea is promoted, merged into another spec, or closed as won't-do.

## Assumptions

- Billing and payments are out of scope platform-wide.

## Notes

- #144 phase 2 (a translation layer so Studio's assistant can use non-OpenAI providers) is the only active thread here.
