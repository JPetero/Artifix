import {
  isTerminalItem,
  type GenerationStatusItem,
  type GenerationStatusResponse,
} from "@/lib/studio/generation-status"

/**
 * The browser's status poller (brief §7 Client status, decision 13.5). It
 * polls our own GET /api/generations/status, which reads MongoDB only, never
 * a server action: Next dispatches server actions one at a time per client,
 * so a polling action would queue Generate and Cancel behind it.
 *
 * - One timer for every generation in flight, batched by id
 *   (MAX_IDS_PER_REQUEST per request), every 3–4 s.
 * - Idle when nothing is watched; paused while the tab is hidden (it
 *   catches up as soon as the tab is visible again).
 * - Errors back off exponentially up to 30 s and never fail a run: the
 *   server alone decides terminal states (its reconciler fails a run that
 *   never finishes), so a watch only settles on a terminal status, or
 *   rejects when the generation is gone. A 401 (the session expired, or a
 *   sign-out in another tab) is one of those errors: the watches stay and
 *   polling backs off until the session is back (decision 13.26).
 */

export const POLL_INTERVAL_MS = 3000
const POLL_JITTER_MS = 1000
const MAX_BACKOFF_MS = 30_000
const MAX_IDS_PER_REQUEST = 50
export const STATUS_ROUTE = "/api/generations/status"
export const NOT_FOUND = "Generation not found."

type Waiter = {
  resolve: (item: GenerationStatusItem) => void
  reject: (reason: Error) => void
  /** Each non-terminal answer (the tile's phase: sending, finishing up). */
  progress?: (item: GenerationStatusItem) => void
}

const waiting = new Map<string, Waiter>()
const inflight = new Map<string, Promise<GenerationStatusItem>>()
let timer: ReturnType<typeof setTimeout> | null = null
let polling = false
let misses = 0
let listening = false

/**
 * Resolves with the generation's terminal status; rejects only when it is
 * gone. `onProgress` (optional, backward compatible) hears every
 * non-terminal answer; a second watch of the same id shares the first one.
 */
export function watchGeneration(
  id: string,
  onProgress?: (item: GenerationStatusItem) => void
): Promise<GenerationStatusItem> {
  const existing = inflight.get(id)
  if (existing) return existing
  const promise = new Promise<GenerationStatusItem>((resolve, reject) => {
    waiting.set(id, {
      ...(onProgress ? { progress: onProgress } : {}),
      resolve: (item) => {
        inflight.delete(id)
        resolve(item)
      },
      reject: (reason) => {
        inflight.delete(id)
        reject(reason)
      },
    })
  })
  inflight.set(id, promise)
  schedule()
  return promise
}

/** Drops one watch without settling it. */
export function unwatchGeneration(id: string): void {
  waiting.delete(id)
  inflight.delete(id)
}

/** Drops every watch without settling it: the studio unmounted. */
export function stopWatching(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  misses = 0
  waiting.clear()
  inflight.clear()
  if (listening && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", onVisible)
    listening = false
  }
}

function hidden(): boolean {
  return (
    typeof document !== "undefined" && document.visibilityState === "hidden"
  )
}

function onVisible(): void {
  if (hidden()) return
  document.removeEventListener("visibilitychange", onVisible)
  listening = false
  schedule(0)
}

function schedule(delay?: number): void {
  if (timer !== null || polling || waiting.size === 0) return
  if (hidden()) {
    if (!listening) {
      document.addEventListener("visibilitychange", onVisible)
      listening = true
    }
    return
  }
  const wait =
    delay ??
    (misses > 0
      ? Math.min(MAX_BACKOFF_MS, POLL_INTERVAL_MS * 2 ** misses)
      : POLL_INTERVAL_MS + Math.random() * POLL_JITTER_MS)
  timer = setTimeout(() => void round(), wait)
}

async function round(): Promise<void> {
  timer = null
  if (hidden()) return schedule()
  polling = true
  let failed = false
  try {
    const ids = [...waiting.keys()]
    for (let at = 0; at < ids.length; at += MAX_IDS_PER_REQUEST) {
      const ok = await poll(ids.slice(at, at + MAX_IDS_PER_REQUEST))
      if (!ok) failed = true
    }
  } catch {
    failed = true
  } finally {
    misses = failed ? misses + 1 : 0
    polling = false
    schedule()
  }
}

/** One request; false when it should count as a miss. */
async function poll(ids: string[]): Promise<boolean> {
  const response = await fetch(
    `${STATUS_ROUTE}?ids=${ids.map(encodeURIComponent).join(",")}`,
    { cache: "no-store", credentials: "same-origin" }
  )
  // Anything but an answer about these ids (401 included) is a miss: the
  // runs keep their tiles and the next round waits longer.
  if (response.status !== 200 && response.status !== 404) return false
  const body = (await response.json()) as Partial<GenerationStatusResponse>
  for (const item of body.items ?? [])
    if (isTerminalItem(item)) settle(item.id, item)
    else waiting.get(item.id)?.progress?.(item)
  for (const id of body.notFound ?? []) settle(id, new Error(NOT_FOUND))
  return true
}

function settle(id: string, outcome: GenerationStatusItem | Error): void {
  const waiter = waiting.get(id)
  if (!waiter) return
  waiting.delete(id)
  if (outcome instanceof Error) waiter.reject(outcome)
  else waiter.resolve(outcome)
}
