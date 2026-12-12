import { describe, expect, it } from 'vitest'

import type { LogLine } from '@/lib/project-logs'
import {
  bucketService,
  buildRequestActivity,
  parseAuthLine,
  parseStorageLine,
} from '@/lib/project-requests'

/**
 * Fixtures use the real line shapes, with no real addresses or tokens: auth is GoTrue's
 * "request completed" JSON, storage is its per-request JSON. Timestamps come from Docker's
 * `--timestamps` prefix exactly as `readServiceLogs` produces them.
 */
const authLine = (at: string, method: string, status: number): LogLine => ({
  at,
  severity: 'info',
  text: JSON.stringify({
    component: 'api',
    level: 'info',
    method,
    msg: 'request completed',
    path: '/token',
    request_id: 'req-fixture',
    status,
    time: at,
  }),
})

const storageLine = (at: string, method: string, status: number): LogLine => ({
  at,
  severity: 'info',
  text: JSON.stringify({
    level: 30,
    time: Date.parse(at),
    type: 'request',
    tenantId: 'example-project',
    req: { method, url: '/object/bucket/file.txt' },
    res: { statusCode: status },
    msg: 'example-project | POST | 200 | req-fixture | /object/bucket/file.txt',
  }),
})

describe('request line parsing', () => {
  it('reads GoTrue request-completed lines only', () => {
    expect(parseAuthLine(authLine('2026-12-12T04:00:05.000Z', 'POST', 200).text)).toEqual({
      method: 'POST',
      status: 200,
    })
    expect(parseAuthLine(JSON.stringify({ msg: 'audit_event', status: 200 }))).toBeNull()
    expect(parseAuthLine('plain text without json')).toBeNull()
  })

  it('reads storage request lines only', () => {
    expect(parseStorageLine(storageLine('2026-12-12T04:00:05.000Z', 'GET', 404).text)).toEqual({
      method: 'GET',
      status: 404,
    })
    expect(parseStorageLine(JSON.stringify({ type: 'event', res: { statusCode: 200 } }))).toBeNull()
  })
})

describe('bucketing', () => {
  const now = Date.parse('2026-12-12T04:10:30.000Z')

  it('counts per minute, aligned to the window, and counts 4xx/5xx as errors', () => {
    const activity = bucketService(
      'auth',
      [
        authLine('2026-12-12T04:08:01.000Z', 'POST', 200),
        authLine('2026-12-12T04:08:59.000Z', 'POST', 400),
        authLine('2026-12-12T04:10:00.500Z', 'GET', 200),
        authLine('2026-12-12T03:00:00.000Z', 'GET', 200), // outside the window: counted in range only
      ],
      now,
      10
    )
    expect(activity.status).toBe('ok')
    expect(activity.requests).toBe(3)
    expect(activity.errors).toBe(1)
    expect(activity.buckets).toHaveLength(10)
    // Window ends at 04:10; 04:08 is index 8, 04:10 is index 10 but the window is 04:01..04:10.
    expect(activity.buckets.reduce((a, b) => a + b, 0)).toBe(3)
    expect(activity.firstAt).toBe('2026-12-12T03:00:00.000Z')
    expect(activity.lastAt).toBe('2026-12-12T04:10:00.500Z')
  })

  it('merges services and reports the real covered range', () => {
    const auth = bucketService('auth', [authLine('2026-12-12T04:05:00.000Z', 'POST', 200)], now, 10)
    const storage = bucketService('storage', [storageLine('2026-12-12T04:07:00.000Z', 'GET', 200)], now, 10)
    const merged = buildRequestActivity([auth, storage], now, 10)

    expect(merged.totalRequests).toBe(2)
    expect(merged.coveredFrom).toBe('2026-12-12T04:05:00.000Z')
    expect(merged.coveredTo).toBe('2026-12-12T04:07:00.000Z')
    expect(merged.notCounted).toEqual(['rest', 'realtime', 'functions'])
    expect(merged.totals.reduce((a, b) => a + b, 0)).toBe(2)
  })

  it('keeps unavailable and absent services out of the totals', () => {
    const unavailable = { service: 'auth' as const, status: 'unavailable' as const, requests: 0, errors: 0, buckets: [], firstAt: null, lastAt: null }
    const absent = { service: 'storage' as const, status: 'absent' as const, requests: 0, errors: 0, buckets: [], firstAt: null, lastAt: null }
    const merged = buildRequestActivity([unavailable, absent], now, 5)
    expect(merged.totalRequests).toBe(0)
    expect(merged.unavailable).toEqual(['auth'])
    expect(merged.absent).toEqual(['storage'])
    expect(merged.coveredFrom).toBeNull()
  })
})
