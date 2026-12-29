/**
 * Started once when the server boots (Next.js instrumentation hook).
 *
 * The idle reaper lives here rather than in a scheduler outside the app: what it stops are this
 * app's own service groups, so it belongs to the app's lifetime. A panel that is not running has no
 * services to reap, and there is no second moving part to secure, monitor or discover later.
 */
export async function register(): Promise<void> {
  // The instrumentation hook also runs for the edge runtime, where there is no database client and
  // no docker socket. The reaper only makes sense in the node server.
  //
  // Written as `if (process.env.NEXT_RUNTIME === 'nodejs') { ... }` and not as an early return: the
  // value is inlined per compilation, and only this shape lets the bundler drop the branch — and
  // with it the import — from the edge bundle. With an early return the import survives into the
  // edge compilation, which then fails on the node-only modules it pulls in.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { startOnce } = await import('./lib/idle-reaper-runtime')
      startOnce()
    } catch (error) {
      // Never let optional housekeeping prevent the server from starting: a panel that boots without
      // the reaper is degraded, a panel that does not boot is down.
      console.error(
        `[instrumentation] idle reaper did not start: ${error instanceof Error ? error.message : error}`
      )
    }

    try {
      const { startBackupSchedulerOnce } = await import('./lib/backup-scheduler-runtime')
      startBackupSchedulerOnce()
    } catch (error) {
      console.error(
        `[instrumentation] backup scheduler did not start: ${error instanceof Error ? error.message : error}`
      )
    }

    try {
      // A redeploy brings a new image; the relay follows it.
      const { syncMailRelay } = await import('./lib/mail-relay')
      void syncMailRelay()
    } catch (error) {
      console.error(`[instrumentation] mail relay was not started: ${error instanceof Error ? error.message : error}`)
    }

    try {
      // The panel's own host as a file-provider route, so a redeploy needs no Docker re-discovery
      // and does not answer 503 for minutes (#108).
      const { ensurePanelFileRoute } = await import('./lib/traefik')
      const file = await ensurePanelFileRoute()
      if (file) console.log(`[instrumentation] panel file route written: ${file}`)
    } catch (error) {
      console.error(
        `[instrumentation] panel file route could not be written: ${error instanceof Error ? error.message : error}`
      )
    }
  }
}
