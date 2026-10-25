/**
 * One Generate press, one submit. The submit server action can take a while
 * (up to a minute when Higgsfield needs retries, decision 3.4), and the feed
 * tile that locks Generate only appears once it answers. Until then another
 * press (a double-click, an impatient second click) would create a second
 * generation, and from Phase 5 a second debit. While a submit is in flight,
 * further calls resolve to null without running. Pure; safe on the client.
 */
export type SubmitGate = {
  /** True while a task is running. */
  readonly busy: boolean
  /** Runs `task` unless one is already running; then resolves to null. */
  run<T>(task: () => Promise<T>): Promise<T | null>
}

export function createSubmitGate(): SubmitGate {
  let busy = false
  return {
    get busy() {
      return busy
    },
    async run<T>(task: () => Promise<T>): Promise<T | null> {
      if (busy) return null
      busy = true
      try {
        return await task()
      } finally {
        busy = false
      }
    },
  }
}
