'use client'

import { useMemo, useState } from 'react'
import { Activity, ChevronDown } from 'lucide-react'

import type { RequestActivity } from '@/lib/project-requests'

/**
 * Requests per minute from the service logs.
 *
 * Only Auth and Storage write per-request lines at the configured log levels; the data API
 * (PostgREST), Realtime and Functions are named as not counted rather than drawn as zero. The
 * caption states the window and the log cap, because `docker logs --tail` can cover less than the
 * full hour.
 */
export function RequestActivityChart({ activity }: { activity: RequestActivity }) {
  const [tableOpen, setTableOpen] = useState(false)

  const max = Math.max(1, ...activity.totals)
  const width = 760
  const height = 170
  const left = 34
  const right = 8
  const top = 10
  const bottom = 24
  const plotWidth = width - left - right
  const plotHeight = height - top - bottom
  const slot = plotWidth / activity.windowMinutes
  const barWidth = Math.max(1.5, slot * 0.62)

  const byService = useMemo(
    () => Object.fromEntries(activity.services.map((service) => [service.service, service])),
    [activity.services]
  )

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const rangeLabel =
    activity.coveredFrom && activity.coveredTo
      ? `${new Date(activity.coveredFrom).toLocaleString()} – ${new Date(activity.coveredTo).toLocaleString()}`
      : 'no request lines in the window'

  const nothingReadable =
    activity.totalRequests === 0 &&
    activity.services.every((service) => service.status !== 'ok')

  const minuteRows = activity.minutes
    .map((minute, index) => ({
      minute,
      auth: byService.auth && byService.auth.status === 'ok' ? byService.auth.buckets[index] ?? 0 : null,
      storage:
        byService.storage && byService.storage.status === 'ok' ? byService.storage.buckets[index] ?? 0 : null,
      total: activity.totals[index] ?? 0,
    }))
    .filter((row) => row.total > 0)

  return (
    <section className="rounded-xl border border-border bg-card">
      <style>{`
        .ra-auth { fill: #77b135; }
        .ra-storage { fill: #3b82f6; }
        .dark .ra-auth { fill: #6aa62a; }
        .dark .ra-storage { fill: #5b93e6; }
        .ra-swatch-auth { background: #77b135; }
        .ra-swatch-storage { background: #3b82f6; }
        .dark .ra-swatch-auth { background: #6aa62a; }
        .dark .ra-swatch-storage { background: #5b93e6; }
      `}</style>

      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold text-foreground">Requests per minute</h2>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="ra-swatch-auth inline-block h-2 w-2 rounded-sm" /> Auth
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="ra-swatch-storage inline-block h-2 w-2 rounded-sm" /> Storage
          </span>
          <span>
            {activity.totalRequests} request{activity.totalRequests === 1 ? '' : 's'}
            {activity.totalErrors > 0 ? ` · ${activity.totalErrors} with a 4xx/5xx status` : ''}
          </span>
        </div>
      </header>

      <div className="px-5 py-4">
        {nothingReadable ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Request logs are unavailable for this project right now
            {activity.unavailable.length > 0 ? ` (${activity.unavailable.join(', ')})` : ''}.
          </p>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            width="100%"
            role="img"
            aria-label={`Requests per minute for the last ${activity.windowMinutes} minutes, Auth and Storage only`}
          >
            {[0, 0.5, 1].map((fraction) => {
              const y = top + plotHeight * (1 - fraction)
              return (
                <g key={fraction}>
                  <line x1={left} x2={width - right} y1={y} y2={y} stroke="currentColor" strokeOpacity={0.12} />
                  <text x={left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="currentColor" fillOpacity={0.55}>
                    {Math.round(max * fraction)}
                  </text>
                </g>
              )
            })}

            {activity.minutes.map((minute, index) => {
              const auth = byService.auth && byService.auth.status === 'ok' ? byService.auth.buckets[index] ?? 0 : null
              const storage =
                byService.storage && byService.storage.status === 'ok' ? byService.storage.buckets[index] ?? 0 : null
              const authHeight = ((auth ?? 0) / max) * plotHeight
              const storageHeight = ((storage ?? 0) / max) * plotHeight
              const x = left + index * slot + (slot - barWidth) / 2
              const total = activity.totals[index] ?? 0
              const label = new Date(minute).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              if (total === 0) return null
              return (
                <g key={minute}>
                  <title>
                    {label}: {auth ?? 0} Auth, {storage ?? 0} Storage
                  </title>
                  {auth ? (
                    <rect
                      className="ra-auth"
                      x={x}
                      y={top + plotHeight - authHeight}
                      width={barWidth}
                      height={Math.max(1, authHeight)}
                      rx={1.5}
                    />
                  ) : null}
                  {storage ? (
                    <rect
                      className="ra-storage"
                      x={x}
                      y={top + plotHeight - authHeight - storageHeight - (auth ? 2 : 0)}
                      width={barWidth}
                      height={Math.max(1, storageHeight - (auth ? 2 : 0))}
                      rx={1.5}
                    />
                  ) : null}
                </g>
              )
            })}

            <line
              x1={left}
              x2={width - right}
              y1={top + plotHeight}
              y2={top + plotHeight}
              stroke="currentColor"
              strokeOpacity={0.3}
            />
            <text x={left} y={height - 6} fontSize="9" fill="currentColor" fillOpacity={0.55}>
              {activity.minutes.length > 0 ? formatTime(activity.minutes[0]) : ''}
            </text>
            <text x={width - right} y={height - 6} textAnchor="end" fontSize="9" fill="currentColor" fillOpacity={0.55}>
              {activity.minutes.length > 0 ? formatTime(activity.minutes[activity.minutes.length - 1]) : ''}
            </text>
          </svg>
        )}

        <p className="mt-3 text-xs text-muted-foreground">
          Counted: Auth and Storage request logs. Not counted: the data API (REST), Realtime and
          Functions, which do not write per-request access logs at the current level.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Window: last {activity.windowMinutes} minutes. Lines seen: {rangeLabel}. Logs keep at most
          the most recent 2,000 lines per service, so a busy project can show a shorter range than
          the window.
        </p>
        {activity.absent.length > 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Not installed for this project: {activity.absent.join(', ')}. Not counted.
          </p>
        ) : null}
        {activity.unavailable.length > 0 && !nothingReadable ? (
          <p className="mt-1 text-xs text-amber-500">
            Could not read logs for: {activity.unavailable.join(', ')}. Those are shown as zero, not as
            measured.
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => setTableOpen((open) => !open)}
          className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
          aria-expanded={tableOpen}
        >
          <ChevronDown className={`h-3 w-3 transition-transform ${tableOpen ? 'rotate-180' : ''}`} />
          {tableOpen ? 'Hide numbers' : 'Show numbers'}
        </button>

        {tableOpen ? (
          <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5">Minute</th>
                  <th className="px-2 py-1.5">Auth</th>
                  <th className="px-2 py-1.5">Storage</th>
                  <th className="px-2 py-1.5">Total</th>
                </tr>
              </thead>
              <tbody>
                {minuteRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-2 py-3 text-muted-foreground">
                      No requests in the window.
                    </td>
                  </tr>
                ) : (
                  minuteRows.map((row) => (
                    <tr key={row.minute} className="border-t border-border">
                      <td className="px-2 py-1">{formatTime(row.minute)}</td>
                      <td className="px-2 py-1">{row.auth ?? 'unavailable'}</td>
                      <td className="px-2 py-1">{row.storage ?? 'unavailable'}</td>
                      <td className="px-2 py-1">{row.total}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  )
}
