/**
 * The audit trail as an operator reads it (#159, #142).
 *
 * Entries record key *names*, never secret values, by design. This is the second line of defence:
 * any metadata field whose name looks like a credential is redacted before it leaves the server, so
 * a future writer that forgets the rule still cannot leak a secret through the viewer.
 */
const SECRET_KEY = /(pass(word)?|secret|token|api[_-]?key|private|credential|^key$|_key$|jwt)/i

export function redactMetadata(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[…]'
  if (Array.isArray(value)) return value.map((v) => redactMetadata(v, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SECRET_KEY.test(k) && (typeof v === 'string' || typeof v === 'number') ? '[redacted]' : redactMetadata(v, depth + 1),
      ])
    )
  }
  return value
}

export interface AuditEntryView {
  id: string
  at: string
  action: string
  actor: string | null
  targetType: string | null
  targetId: string | null
  metadata: unknown
}

export function toAuditView(row: {
  id: string
  createdAt: Date
  action: string
  actorEmail: string | null
  actorId: string | null
  targetType: string | null
  targetId: string | null
  metadata: unknown
}): AuditEntryView {
  return {
    id: row.id,
    at: row.createdAt.toISOString(),
    action: row.action,
    actor: row.actorEmail ?? row.actorId,
    targetType: row.targetType,
    targetId: row.targetId,
    metadata: redactMetadata(row.metadata ?? null),
  }
}

/** Page size bounds: a busy organization stays fast. */
export function auditLimit(raw: string | null): number {
  const n = Number(raw ?? 50)
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 200) : 50
}
