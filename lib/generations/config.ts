import "server-only"

import type { Surface } from "@/generation/catalog/types"
import type { GenerationStatus } from "@/lib/db/schemas"

/**
 * Lifecycle timing and limits (brief §7, decisions 3.4, 3.5, 3.15). All in
 * one place so Phase 5 (plans) and Phase 8 (tuning) change numbers, not code.
 */

export const IN_FLIGHT_STATUSES = [
  "pending_submit",
  "queued",
  "in_progress",
] as const satisfies readonly GenerationStatus[]

/** Interactive submits: 4 attempts within 60 s (decision 3.4). */
export const SUBMIT_DEADLINE_MS = 60_000

export const RECONCILE = {
  /** A `pending_submit` run this old (since its last attempt) is resubmitted with the same key. */
  pendingSubmitAfterMs: 2 * 60_000,
  /** A queued / in-progress run with no update for this long is re-fetched (brief §7)... */
  staleRunningMs: 3 * 60_000,
  /** ...unless webhooks are off (reconcile-only): then every run, on every cron tick. */
  staleRunningWithoutWebhooksMs: 0,
  /** A run re-fetched less than this long ago is skipped on this tick. */
  recheckMs: 50_000,
  /**
   * The brief's 15-minute rule (decision 13.26): a run still unfinished this
   * long after creation gets a bounded last look. Queued: canceled at
   * Higgsfield, then failed and refunded. Running: watched until
   * RUN_HARD_CAP_MS. Completed: finished normally, never failed.
   */
  timeoutMs: 15 * 60_000,
  /** Consecutive failed last looks (status or cancel unreachable) before a run counts as lost... */
  lostAfterFailedLooks: 3,
  /** ...and only once the first of them is this old (the dev poller ticks every 3 s). */
  lostAfterFailedLooksMs: 2 * 60_000,
  /** Per-tick batch limits. */
  batch: {
    pendingSubmit: 10,
    stale: 25,
    timeouts: 25,
    copies: 10,
    purges: 25,
  },
  /** A resubmit from the cron gets a shorter budget than an interactive submit. */
  resubmitDeadlineMs: 15_000,
  /** Stop starting new work after this much of the tick (Vercel maxDuration is 60 s). */
  budgetMs: 40_000,
  /** Every call and copy of a tick ends by then, inside the route's 60 s maxDuration. */
  lifetimeMs: 55_000,
  /** One status or cancel call from the reconciler (minor 2 of the Phase 3 review). */
  call: { timeoutMs: 4000, attempts: 2 },
  /** A platform call starts only with this much of the lifetime left (2 × 4 s plus backoff). */
  callReserveMs: 10_000,
  /** Items worked on at once. */
  parallel: 4,
} as const

/**
 * The hard cap (decision 13.26): a run Higgsfield still reports as running
 * (or that we cannot see at all) is failed and refunded this long after its
 * creation, with the timed-out message and an operator alert. A run
 * Higgsfield completed is never failed.
 */
export const RUN_HARD_CAP_MS = 45 * 60_000

/**
 * A status 404 ("not found or another account") fails a run as lost only
 * once it has been seen on this many looks, spanning at least `ms`: one 404
 * can be a lagging replica, and many at once a key from another account.
 */
export const LOST_AFTER_NOT_FOUND = { looks: 3, ms: 3 * 60_000 } as const
/** This many 404s in one reconciler tick raise an operator alert (key rotated to another account?). */
export const NOT_FOUND_ALERT_THRESHOLD = 5

/** After Higgsfield completes, how long the tile waits for our copy before showing the platform's URLs. */
export const COPY_GRACE_MS = 5 * 60_000
/**
 * One copyOutputs call ends by then, whatever its caller: inside the
 * webhook route's 300 s maxDuration, where the deferred copy runs.
 */
export const COPY_MAX_MS = 270_000
/** A caller that does not know its own lifetime (refresh, dev) gets this much. */
export const COPY_DEFAULT_BUDGET_MS = 50_000
/** An output copy starts only with this much budget left. */
export const COPY_MIN_MS = 5000
/** A source that sends no bytes for this long is aborted (before the headers too). */
export const COPY_STALL_MS = 30_000
/**
 * One finalizer copies a run's outputs at a time. The lease outlives the
 * longest possible copy (COPY_MAX_MS), so it never runs out under a live
 * copier; a crashed copier's lease does. Each lease carries a token, and only
 * its holder releases it.
 */
export const COPY_LEASE_MS = 6 * 60_000
/**
 * Copies still pending on a completed run: retried with exponential backoff
 * (1 min doubling to 1 h, `nextCopyAt`), at most `maxRetries` rounds, and
 * given up (outputs marked unavailable, alert) at `expiresAt`.
 */
export const COPY_RETRY = {
  baseMs: 60_000,
  maxMs: 60 * 60_000,
  maxRetries: 48,
} as const
/** Purges that failed: the same backoff (`nextPurgeAt`); an alert at `alertAfter` failures. */
export const PURGE_RETRY = {
  baseMs: 60_000,
  maxMs: 60 * 60_000,
  alertAfter: 10,
} as const
/**
 * Copy sources (decision 13.26): https hosts allowed for Higgsfield outputs.
 * Empty allows any public host; fill it once a real key shows the CDN hosts
 * (Phase 8). In production every hop must also resolve to public addresses.
 */
export const COPY_SOURCE_HOSTS: readonly string[] = []

/** Exponential backoff: `base` doubling per failure, capped at `max`. */
export function backoffMs(
  failures: number,
  policy: { baseMs: number; maxMs: number }
): number {
  const exponent = Math.max(0, Math.min(failures - 1, 30))
  return Math.min(policy.maxMs, policy.baseMs * 2 ** exponent)
}

/**
 * Parallel generations per user and surface. The site's tiers are Free 1,
 * Starter 2 video / 4 image, Plus 6 / 8 (brief §7); until Phase 5 attaches
 * plans, everyone gets the Starter numbers. `concurrencyLimit` (limits.ts)
 * is the seam Phase 5 replaces.
 */
export const DEFAULT_CONCURRENCY: Readonly<Record<Surface, number>> = {
  image: 4,
  video: 2,
  audio: 2,
}

/**
 * The account-wide soft cap on runs in flight (decision 3.15): Higgsfield
 * queues above its concurrency limit and refuses (429) only when its queue
 * holds a multiple of it. We refuse new submits before that point.
 */
export const GLOBAL_QUEUE_FACTOR = 8

/** Status route: ids per request. */
export const MAX_STATUS_IDS = 50
