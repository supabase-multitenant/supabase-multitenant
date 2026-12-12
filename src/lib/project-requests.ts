import { readServiceLogs, type LogLine } from './project-logs'

/**
 * Request activity from the service logs the stack already writes.
 *
 * Auth (GoTrue) logs one JSON line per completed request; Storage logs one JSON line per request.
 * PostgREST (the data API), Realtime and Functions do not emit per-request access logs at the
 * configured log levels, so they are reported as "not counted" rather than as zero. The chart says
 * exactly that, because a zero column for the busiest service would be a lie.
 *
 * Everything in this file except `readProjectRequestActivity` is pure and unit-tested against real
 * line shapes.
 */

export type CountedService = 'auth' | 'storage'
export type RequestServiceStatus = 'ok' | 'absent' | 'unavailable'
export type ServiceStatus = RequestServiceStatus | 'not-counted'

export interface ServiceActivity {
  service: CountedService
  status: RequestServiceStatus
  requests: number
  errors: number
  /** One count per minute, oldest first; length is the window in minutes. */
  buckets: number[]
  firstAt: string | null
  lastAt: string | null
}

export interface RequestActivity {
  windowMinutes: number
  /** Minute bucket starts, ISO, oldest first. */
  minutes: string[]
  services: ServiceActivity[]
  /** Services with no request access log at all (named so the UI can say so). */
  notCounted: string[]
  totalRequests: number
  totalErrors: number
  /** Oldest/newest request line actually seen, across the counted services. */
  coveredFrom: string | null
  coveredTo: string | null
  unavailable: string[]
  absent: string[]
  /** Per-minute total, for the chart's top-level shape. */
  totals: number[]
}

const SERVICES: CountedService[] = ['auth', 'storage']
export const NOT_COUNTED = ['rest', 'realtime', 'functions'] as const

/** GoTrue: `{"msg":"request completed","method":"POST","path":"/token","status":200,...}`. */
export function parseAuthLine(text: string): { method: string; status: number } | null {
  if (!/"msg"\s*:\s*"request completed"/.test(text)) return null
  const method = /"method"\s*:\s*"([A-Z]+)"/.exec(text)?.[1]
  const status = Number(/"status"\s*:\s*(\d{3})/.exec(text)?.[1])
  if (!method || !Number.isInteger(status)) return null
  return { method, status }
}

/**
 * Storage: `{"type":"request",...,"req":{"method":"POST","url":"/object/..."},"res":{"statusCode":200}}`.
 * The tenantId in these lines is the project slug, not a credential.
 */
export function parseStorageLine(text: string): { method: string; status: number } | null {
  if (!/"type"\s*:\s*"request"/.test(text)) return null
  const method = /"method"\s*:\s*"([A-Z]+)"/.exec(text)?.[1]
  const status = Number(/"statusCode"\s*:\s*(\d{3})/.exec(text)?.[1])
  if (!method || !Number.isInteger(status)) return null
  return { method, status }
}

export function parseServiceLine(service: CountedService, text: string): { method: string; status: number } | null {
  return service === 'auth' ? parseAuthLine(text) : parseStorageLine(text)
}

function minuteOf(at: string): number | null {
  const ms = Date.parse(at)
  return Number.isFinite(ms) ? Math.floor(ms / 60_000) : null
}

/**
 * Bucket one service's lines into per-minute counts ending at `nowMs`.
 *
 * A line without a usable timestamp, or one that is not a request line, is ignored. The window is
 * aligned to minute boundaries so every chart starts and ends the same way.
 */
export function bucketService(service: CountedService, lines: LogLine[], nowMs: number, windowMinutes = 60): ServiceActivity {
  const end = Math.floor(nowMs / 60_000)
  const start = end - windowMinutes + 1
  const buckets = new Array<number>(windowMinutes).fill(0)
  let requests = 0
  let errors = 0
  let firstAt: string | null = null
  let lastAt: string | null = null

  for (const line of lines) {
    const parsed = parseServiceLine(service, line.text)
    const minute = minuteOf(line.at)
    if (!parsed || minute === null) continue
    if (firstAt === null || line.at < firstAt) firstAt = line.at
    if (lastAt === null || line.at > lastAt) lastAt = line.at
    if (minute < start || minute > end) continue
    buckets[minute - start] += 1
    requests += 1
    if (parsed.status >= 400) errors += 1
  }

  return { service, status: 'ok', requests, errors, buckets, firstAt, lastAt }
}

export function buildRequestActivity(
  services: ServiceActivity[],
  nowMs: number,
  windowMinutes = 60
): RequestActivity {
  const end = Math.floor(nowMs / 60_000)
  const start = end - windowMinutes + 1
  const minutes = Array.from({ length: windowMinutes }, (_, index) =>
    new Date((start + index) * 60_000).toISOString()
  )
  const totals = new Array<number>(windowMinutes).fill(0)
  for (const service of services) {
    if (service.status !== 'ok') continue
    for (let index = 0; index < windowMinutes; index++) totals[index] += service.buckets[index] ?? 0
  }
  const counted = services.filter((service) => service.status === 'ok')
  const froms = counted.map((service) => service.firstAt).filter((value): value is string => !!value)
  const tos = counted.map((service) => service.lastAt).filter((value): value is string => !!value)

  return {
    windowMinutes,
    minutes,
    services,
    notCounted: [...NOT_COUNTED],
    totalRequests: counted.reduce((sum, service) => sum + service.requests, 0),
    totalErrors: counted.reduce((sum, service) => sum + service.errors, 0),
    coveredFrom: froms.length > 0 ? froms.sort()[0] : null,
    coveredTo: tos.length > 0 ? tos.sort()[tos.length - 1] : null,
    unavailable: services.filter((service) => service.status === 'unavailable').map((service) => service.service),
    absent: services.filter((service) => service.status === 'absent').map((service) => service.service),
    totals,
  }
}

/** Read the last `windowMinutes` of request logs for each service that writes them. */
export async function readProjectRequestActivity(
  slug: string,
  now = new Date(),
  windowMinutes = 60
): Promise<RequestActivity> {
  const since = new Date(now.getTime() - windowMinutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const services: ServiceActivity[] = []
  const emptyBuckets = new Array<number>(windowMinutes).fill(0)

  for (const service of SERVICES) {
    try {
      const lines = await readServiceLogs(slug, service, { since, tail: 2000 })
      services.push(bucketService(service, lines, now.getTime(), windowMinutes))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const absent = /No such container|is not running/i.test(message)
      services.push({
        service,
        status: absent ? 'absent' : 'unavailable',
        requests: 0,
        errors: 0,
        buckets: [...emptyBuckets],
        firstAt: null,
        lastAt: null,
      })
    }
  }

  return buildRequestActivity(services, now.getTime(), windowMinutes)
}
