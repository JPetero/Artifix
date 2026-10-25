import "server-only"

import { after } from "next/server"

/**
 * Runs `task` after the response is sent (Next's `after`), so a server
 * action answers at once instead of holding the client's action queue
 * (Next runs one action at a time per client). Outside a request scope
 * (scripts, tests) `after` throws, and the task runs now, unawaited.
 * Failures are logged by name only.
 */
export function runAfterResponse(
  label: string,
  task: () => Promise<unknown>
): void {
  const guarded = () =>
    task().catch((caught: unknown) => {
      console.error(`[${label}] deferred task failed`, {
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    })
  try {
    after(guarded)
  } catch {
    void guarded()
  }
}
