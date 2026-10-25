import "server-only"

import { getCollections } from "@/lib/db/collections"
import { isTerminalStatus, type GenerationDocument } from "@/lib/db/schemas"
import { isFeatureConfigured } from "@/lib/env"
import { higgsfield, type HiggsfieldClient } from "@/lib/higgsfield/client"
import type { HfCancelOutcome } from "@/lib/higgsfield/types"

import {
  IN_FLIGHT_STATUSES,
  NOT_FOUND_ALERT_THRESHOLD,
  RECONCILE,
  RUN_HARD_CAP_MS,
} from "./config"
import {
  FinalizeError,
  finalizeGeneration,
  type FinalizeOptions,
  type FinalizeResult,
} from "./finalize"
import { GENERATION_MESSAGES } from "./messages"
import { copyOutputs, giveUpCopies } from "./outputs"
import { isProviderRun, type ProviderRunDeps } from "./provider-run"
import { purgeGeneration } from "./purge"
import { resubmitGeneration } from "./submit"
import { failGeneration, NOT_TERMINAL } from "./transitions"

/**
 * The reconciler (brief §7; GET /api/cron/reconcile every minute). Each tick,
 * batch-limited and time-boxed (new items start within RECONCILE.budgetMs,
 * and every platform call and copy ends within RECONCILE.lifetimeMs), and
 * idempotent like everything it calls:
 *
 * 1. Timeouts (decision 13.26): a run still unfinished 15 minutes after
 *    creation gets a bounded last look, and we never refund and discard
 *    work Higgsfield is doing or has done:
 *    - the look gets no answer: skipped this tick; after 3 consecutive
 *      failed looks (over 2 minutes or more) the run is lost, failed and
 *      refunded;
 *    - queued: canceled at Higgsfield, and failed and refunded only once
 *      the cancel says canceled ("already started" means it runs);
 *    - in progress (or a status we do not know): watched, and still
 *      "generating" on the tile, until RUN_HARD_CAP_MS (45 minutes) after
 *      creation; then failed and refunded with the timed-out message, and
 *      the operator is alerted (Higgsfield may still bill it);
 *    - completed: finished through the normal completion path, on the
 *      platform URLs at once while its copy is retried; never failed;
 *    - never accepted (`pending_submit`): the look is a resubmit with the
 *      same key. Accepted: as above. Refused: failed and refunded (the
 *      operator is alerted: the first, unclear attempt may still exist).
 * 2. `pending_submit` for 2 minutes (since the last attempt, and after a
 *    429's Retry-After): resubmitted with the same Idempotency-Key and the
 *    persisted body. The API replays the original request id if one was
 *    created; a refusal proves nothing after the unclear first attempt, so
 *    the run waits for step 1.
 * 3. `queued` / `in_progress` with no update for 3 minutes (every tick when
 *    webhooks are off): re-fetched and finalized, at most once per ~minute
 *    each (`checkedAt`).
 * 4. Completed runs whose copy is still pending, by `nextCopyAt` (backoff):
 *    copies retried; given up at `expiresAt`. Deleted runs never.
 * 5. Deleted runs not purged yet, by `nextPurgeAt` (backoff).
 */

export type ReconcileSummary = {
  timedOut: number
  resubmitted: number
  refunded: number
  finalized: number
  copied: number
  purged: number
  errors: number
}

export type ReconcileOptions = {
  now?: () => Date
  client?: HiggsfieldClient
  /** Overrides the stale threshold (the dev poller re-checks every few seconds). */
  staleRunningMs?: number
  recheckMs?: number
  budgetMs?: number
  /** Overrides RECONCILE.lifetimeMs: every call and copy ends by then. */
  lifetimeMs?: number
  /** Direct-provider runs (tests inject the adapter). */
  provider?: ProviderRunDeps
}

/** What one tick knows: its clocks, its client and how much time is left. */
type Tick = {
  /** The (injectable) clock at the start of the tick. */
  now: Date
  clock: () => Date
  client: () => HiggsfieldClient
  /** Wall-clock ms left before the tick's lifetime ends. */
  remaining: () => number
  /** True when a bounded platform call still fits. */
  canCall: () => boolean
  finalize: () => FinalizeOptions
  /** A provider run's look: no Higgsfield client (decision 13.33). */
  providerFinalize: () => FinalizeOptions
  copyDeadline: () => number
  notFound: number
}

export async function reconcile(
  options: ReconcileOptions = {}
): Promise<ReconcileSummary> {
  const clock = options.now ?? (() => new Date())
  const started = Date.now()
  const budget = options.budgetMs ?? RECONCILE.budgetMs
  const lifetimeEnd = started + (options.lifetimeMs ?? RECONCILE.lifetimeMs)
  const inBudget = () => Date.now() - started < budget
  const summary: ReconcileSummary = {
    timedOut: 0,
    resubmitted: 0,
    refunded: 0,
    finalized: 0,
    copied: 0,
    purged: 0,
    errors: 0,
  }
  const { generations } = await getCollections()
  const now = clock()
  const ago = (ms: number) => new Date(now.getTime() - ms)
  let client: HiggsfieldClient | undefined = options.client
  const remaining = () => lifetimeEnd - Date.now()
  const tick: Tick = {
    now,
    clock,
    client: () => (client ??= higgsfield()),
    remaining,
    canCall: () => remaining() >= RECONCILE.callReserveMs,
    finalize: () => ({
      client: tick.client(),
      now: clock,
      timeoutMs: RECONCILE.call.timeoutMs,
      attempts: RECONCILE.call.attempts,
      copyDeadline: lifetimeEnd - 2000,
    }),
    providerFinalize: () => ({
      now: clock,
      timeoutMs: RECONCILE.call.timeoutMs,
      attempts: RECONCILE.call.attempts,
      ...(options.provider ? { provider: options.provider } : {}),
    }),
    copyDeadline: () => lifetimeEnd - 2000,
    notFound: 0,
  }

  const work = async (
    docs: GenerationDocument[],
    step: (doc: GenerationDocument) => Promise<void>
  ) => {
    await pool(docs, RECONCILE.parallel, async (doc) => {
      if (!inBudget()) return
      try {
        await step(doc)
      } catch (caught) {
        summary.errors++
        console.error("[reconcile] step failed", {
          generationId: doc._id,
          name: caught instanceof Error ? caught.name : typeof caught,
        })
      }
    })
  }
  const recheck = options.recheckMs ?? RECONCILE.recheckMs
  const notCheckedSince = (ms: number) => ({
    $or: [{ checkedAt: { $exists: false } }, { checkedAt: { $lt: ago(ms) } }],
  })

  // 1. Timeouts, least recently looked at first, so none starves.
  const expired = await generations
    .find({
      status: { $in: [...IN_FLIGHT_STATUSES] },
      createdAt: { $lt: ago(RECONCILE.timeoutMs) },
      ...notCheckedSince(recheck),
    })
    .sort({ checkedAt: 1, createdAt: 1 })
    .limit(RECONCILE.batch.timeouts)
    .toArray()
  await work(expired, async (doc) => {
    if (await timeOut(doc, tick)) summary.timedOut++
  })

  // 2. Unclear submits.
  const pending = inBudget()
    ? await generations
        .find({
          status: "pending_submit",
          createdAt: { $gte: ago(RECONCILE.timeoutMs) },
          updatedAt: { $lt: ago(RECONCILE.pendingSubmitAfterMs) },
          $or: [
            { "submission.nextAttemptAt": { $exists: false } },
            { "submission.nextAttemptAt": { $lte: now } },
          ],
        })
        .sort({ updatedAt: 1 })
        .limit(RECONCILE.batch.pendingSubmit)
        .toArray()
    : []
  await work(pending, async (doc) => {
    if (remaining() < RECONCILE.resubmitDeadlineMs + 2000) return
    const result = await resubmitGeneration(doc, {
      ...(isProviderRun(doc)
        ? {
            provider: {
              ...options.provider,
              deadlineMs: remaining() - 2000,
            },
          }
        : { client: tick.client() }),
      deadlineMs: RECONCILE.resubmitDeadlineMs,
      now,
    })
    if (result.outcome === "accepted") summary.resubmitted++
    if (result.outcome === "refunded") summary.refunded++
  })

  // 3. Runs with no news.
  const staleMs =
    options.staleRunningMs ??
    (isFeatureConfigured("webhooks")
      ? RECONCILE.staleRunningMs
      : RECONCILE.staleRunningWithoutWebhooksMs)
  const stale = inBudget()
    ? await generations
        .find({
          status: { $in: ["queued", "in_progress"] },
          updatedAt: { $lte: ago(staleMs) },
          ...notCheckedSince(recheck),
        })
        .sort({ updatedAt: 1 })
        .limit(RECONCILE.batch.stale)
        .toArray()
    : []
  await work(stale, async (doc) => {
    if (isProviderRun(doc)) {
      // Only a long-running operation can be looked at; a synchronous
      // call in flight finishes (or times out) on its own.
      if (!doc.hfRequestId || doc.hfCompletedAt || !tick.canCall()) return
      await generations.updateOne(
        { _id: doc._id },
        { $set: { checkedAt: now } }
      )
      const result = await finalizeGeneration(
        { generationId: doc._id },
        tick.providerFinalize()
      )
      if (result?.transitioned) summary.finalized++
      return
    }
    if (doc.hfCompletedAt) {
      const copy = await copyOutputs(doc._id, {
        now: clock,
        deadline: tick.copyDeadline(),
      })
      if (copy.transitioned) summary.finalized++
      return
    }
    if (!tick.canCall()) return
    await generations.updateOne({ _id: doc._id }, { $set: { checkedAt: now } })
    const result = await finalizeGeneration(
      { generationId: doc._id },
      tick.finalize()
    )
    if (result?.notFound) tick.notFound++
    if (result?.transitioned) summary.finalized++
  })

  // 4. Copies still pending on completed runs, by their next retry.
  const copies = inBudget()
    ? await generations
        .find({
          copyPending: true,
          deletedAt: { $exists: false },
          $or: [
            { nextCopyAt: { $exists: false } },
            { nextCopyAt: { $lte: now } },
          ],
        })
        .sort({ nextCopyAt: 1 })
        .limit(RECONCILE.batch.copies)
        .toArray()
    : []
  await work(copies, async (doc) => {
    // The platform URLs are gone: nothing left to copy from.
    if (doc.expiresAt && doc.expiresAt.getTime() <= now.getTime()) {
      await giveUpCopies(doc._id, now, "expired")
      return
    }
    const copy = await copyOutputs(doc._id, {
      now: clock,
      deadline: tick.copyDeadline(),
    })
    if (copy.ran && copy.pending === 0) summary.copied++
  })

  // 5. Purges, by their next retry.
  const purges = inBudget()
    ? await generations
        .find({
          purgePending: true,
          $or: [
            { nextPurgeAt: { $exists: false } },
            { nextPurgeAt: { $lte: now } },
          ],
        })
        .sort({ nextPurgeAt: 1 })
        .limit(RECONCILE.batch.purges)
        .toArray()
    : []
  await work(purges, async (doc) => {
    if (!tick.canCall()) return
    const outcome = await purgeGeneration(doc._id, {
      ...(options.client ? { client: options.client } : {}),
      now: clock,
    })
    if (outcome === "purged") summary.purged++
  })

  if (tick.notFound >= NOT_FOUND_ALERT_THRESHOLD)
    console.error("[reconcile][alert] many requests not found at Higgsfield", {
      count: tick.notFound,
      hint: "a platform key from another account answers 404 for our requests",
    })
  return summary
}

/** Step 1 for one run; true when this call closed it (failed, or completed). */
async function timeOut(doc: GenerationDocument, tick: Tick): Promise<boolean> {
  const pastCap =
    tick.now.getTime() - doc.createdAt.getTime() >= RUN_HARD_CAP_MS
  if (isProviderRun(doc)) return providerTimeOut(doc, tick, pastCap)
  if (doc.hfCompletedAt) return completeAtTimeout(doc, tick)

  let current = doc
  if (!current.hfRequestId) {
    const looked = await lastSubmitLook(current, tick, pastCap)
    if (typeof looked === "boolean") return looked
    current = looked
  }

  if (!tick.canCall()) return false
  let result: FinalizeResult | null
  try {
    result = await finalizeGeneration(
      { generationId: current._id },
      { ...tick.finalize(), copy: "defer" }
    )
  } catch (caught) {
    if (!(caught instanceof FinalizeError)) throw caught
    return failedLook(current, tick, pastCap)
  }
  if (!result) return false
  if (result.notFound) tick.notFound++
  // A look that got an answer ends any streak of failed ones (finalize
  // cleared it in the database too).
  else current = { ...current, lookFailures: undefined }
  if (isTerminalStatus(result.status)) return result.transitioned
  // Higgsfield completed it: never failed, finished through the normal path.
  if (result.copyQueued) return completeAtTimeout(current, tick)
  // A 404 that has not persisted long enough to call the request lost.
  if (result.notFound) return pastCap ? closeAtCap(current, "not_found") : false

  if (result.status === "queued") {
    const cancel = await cancelQueued(current, tick, pastCap)
    if (cancel !== "started") return cancel === "closed"
  }
  // Higgsfield is working on it (or reports a status we do not know): the
  // tile keeps "generating" until the hard cap.
  return pastCap ? closeAtCap(current, result.status) : false
}

/**
 * Step 1 for a direct-provider run (decision 13.33). A synchronous call
 * (or one never sent) has nothing to look up, and 15 minutes is far past
 * any call's own deadline: it is over, failed and refunded. A long-running
 * operation gets the same last look, failed-look streak and hard cap as a
 * Higgsfield request; no provider documents a cancel for one.
 */
async function providerTimeOut(
  doc: GenerationDocument,
  tick: Tick,
  pastCap: boolean
): Promise<boolean> {
  if (!doc.hfRequestId) {
    const { transitioned } = await failGeneration(
      doc,
      "failed",
      GENERATION_MESSAGES.timedOut
    )
    if (transitioned)
      console.error("[reconcile][alert] provider run timed out", {
        generationId: doc._id,
        status: doc.status,
      })
    return transitioned
  }
  if (!tick.canCall()) return false
  let result: FinalizeResult | null
  try {
    result = await finalizeGeneration(
      { generationId: doc._id },
      tick.providerFinalize()
    )
  } catch (caught) {
    if (!(caught instanceof FinalizeError)) throw caught
    return failedLook(doc, tick, pastCap)
  }
  if (!result) return false
  if (isTerminalStatus(result.status)) return result.transitioned
  return pastCap ? closeAtCap(doc, result.status) : false
}

/** A run Higgsfield completed: on the platform URLs now, the copy retried. */
async function completeAtTimeout(
  doc: GenerationDocument,
  tick: Tick
): Promise<boolean> {
  const copy = await copyOutputs(doc._id, {
    now: tick.clock,
    forceFallback: true,
    deadline: tick.copyDeadline(),
  })
  return copy.transitioned
}

/**
 * The last look at a run that was never accepted: a resubmit with the same
 * key. Returns the run with its new request id when accepted, else whether
 * this call closed it.
 */
async function lastSubmitLook(
  doc: GenerationDocument,
  tick: Tick,
  pastCap: boolean
): Promise<GenerationDocument | boolean> {
  if (doc.status !== "pending_submit") {
    // In flight without a request id: nothing can be looked at.
    const { transitioned } = await failGeneration(
      doc,
      "failed",
      GENERATION_MESSAGES.timedOut
    )
    return transitioned
  }
  if (tick.remaining() < RECONCILE.resubmitDeadlineMs + 2000) return false
  const resubmit = await resubmitGeneration(doc, {
    client: tick.client(),
    deadlineMs: RECONCILE.resubmitDeadlineMs,
    now: tick.now,
  })
  switch (resubmit.outcome) {
    case "accepted": {
      const { generations } = await getCollections()
      const fresh = await generations.findOne({ _id: doc._id })
      return fresh?.hfRequestId ? fresh : false
    }
    case "refunded":
      return true
    case "rejected": {
      // Not proof that nothing exists (the first attempt was unclear), but
      // nothing shows Higgsfield working on it: the 15-minute rule applies.
      const { transitioned } = await failGeneration(
        doc,
        "failed",
        resubmit.message
      )
      if (transitioned)
        console.error(
          "[reconcile][alert] unsent generation refused at the timeout",
          {
            generationId: doc._id,
            status: resubmit.status,
            hint: "the first, unclear attempt may still exist at Higgsfield",
          }
        )
      return transitioned
    }
    case "skipped":
      return pastCap ? closeAtCap(doc, "pending_submit") : false
    case "rate_limited":
    case "unclear":
      return failedLook(doc, tick, pastCap)
  }
}

/** A queued run past the timeout: canceled (free), then failed and refunded. */
async function cancelQueued(
  doc: GenerationDocument,
  tick: Tick,
  pastCap: boolean
): Promise<"closed" | "open" | "started"> {
  if (!tick.canCall() || !doc.hfRequestId) return "open"
  let outcome: HfCancelOutcome
  try {
    outcome = await tick
      .client()
      .cancel(doc.hfCancelUrl ?? doc.hfRequestId, RECONCILE.call)
  } catch {
    return (await failedLook(doc, tick, pastCap)) ? "closed" : "open"
  }
  const { generations } = await getCollections()
  if (outcome === "already_started") {
    // It runs now: keep watching it like any run in progress.
    await generations.updateOne(
      { _id: doc._id, status: "queued" },
      { $set: { status: "in_progress", updatedAt: tick.clock() } }
    )
    return "started"
  }
  const { transitioned } = await failGeneration(
    doc,
    "failed",
    GENERATION_MESSAGES.timedOut,
    { hfStatus: "canceled" }
  )
  if (transitioned)
    console.error("[reconcile][alert] generation timed out while queued", {
      generationId: doc._id,
      requestId: doc.hfRequestId,
    })
  return transitioned ? "closed" : "open"
}

/** The hard cap: failed and refunded, while Higgsfield may still bill it. */
async function closeAtCap(
  doc: GenerationDocument,
  seen: string
): Promise<boolean> {
  const { transitioned } = await failGeneration(
    doc,
    "failed",
    GENERATION_MESSAGES.timedOut
  )
  if (transitioned)
    console.error("[reconcile][alert] generation reached the hard cap", {
      generationId: doc._id,
      requestId: doc.hfRequestId,
      status: seen.slice(0, 40),
      ageMinutes: Math.round((Date.now() - doc.createdAt.getTime()) / 60_000),
    })
  return transitioned
}

/**
 * A last look that got no answer: counted, and the run is skipped this
 * tick. Once the looks have failed RECONCILE.lostAfterFailedLooks times in
 * a row over RECONCILE.lostAfterFailedLooksMs (or at the hard cap), the run
 * is lost: failed and refunded, with an alert.
 */
async function failedLook(
  doc: GenerationDocument,
  tick: Tick,
  pastCap: boolean
): Promise<boolean> {
  const at = tick.now
  const count = (doc.lookFailures?.count ?? 0) + 1
  const since = doc.lookFailures?.since ?? at
  const lost =
    pastCap ||
    (count >= RECONCILE.lostAfterFailedLooks &&
      at.getTime() - since.getTime() >= RECONCILE.lostAfterFailedLooksMs)
  if (!lost) {
    const { generations } = await getCollections()
    await generations.updateOne(
      { _id: doc._id, status: NOT_TERMINAL },
      { $set: { lookFailures: { count, since }, checkedAt: at } }
    )
    return false
  }
  const { transitioned } = await failGeneration(
    doc,
    "failed",
    doc.hfRequestId && !pastCap
      ? GENERATION_MESSAGES.lost
      : GENERATION_MESSAGES.timedOut
  )
  if (transitioned)
    console.error(
      "[reconcile][alert] generation lost: no answer at the timeout",
      {
        generationId: doc._id,
        requestId: doc.hfRequestId,
        failedLooks: count,
      }
    )
  return transitioned
}

async function pool<T>(
  items: T[],
  size: number,
  run: (item: T) => Promise<void>
): Promise<void> {
  let next = 0
  const workers = Array.from(
    { length: Math.min(size, items.length) },
    async () => {
      while (next < items.length) {
        const item = items[next++]!
        await run(item)
      }
    }
  )
  await Promise.all(workers)
}
