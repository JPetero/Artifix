import "server-only"

import { randomUUID } from "node:crypto"

import { imageSize } from "image-size"

import { getCollections } from "@/lib/db/collections"
import {
  isTerminalStatus,
  type GenerationDocument,
  type GenerationOutput,
  type GenerationStatus,
} from "@/lib/db/schemas"
import type { HfResult } from "@/lib/higgsfield/types"
import { getStorage, StorageCopyError, type MediaStorage } from "@/lib/storage"
import { outputExtension, outputKey } from "@/lib/storage/keys"
import { aspectFromSettings } from "@/lib/studio/history"

import {
  backoffMs,
  COPY_DEFAULT_BUDGET_MS,
  COPY_GRACE_MS,
  COPY_LEASE_MS,
  COPY_MAX_MS,
  COPY_MIN_MS,
  COPY_RETRY,
  COPY_STALL_MS,
} from "./config"
import { isAllowedCopySource } from "./media"
import { NOT_TERMINAL } from "./transitions"

/**
 * Completed runs: every output is copied to our storage (decision 3.9) at
 * `u/{userId}/{generationId}/{n}.{ext}` with its content type, and the
 * copy state is tracked per output (`copiedAt`). The run turns `completed`
 * only once every output is ours, so the feed never shows a Higgsfield URL
 * for a copied output. Past COPY_GRACE_MS after Higgsfield finished (or at
 * the reconciler's timeout, `forceFallback`), the run completes on the
 * Higgsfield URLs first (`copyPending`), before any copy is tried, so a
 * copy that outlives its function can never leave it in progress
 * (decision 13.26). The reconciler then retries with backoff
 * (`nextCopyAt`), swapping each URL as its copy lands, and gives up at
 * `expiresAt` (outputs marked `unavailable`).
 *
 * Every copy is bounded by the caller's deadline and a stall timeout, and
 * one copier works at a time: a lease that outlives the longest copy, with
 * a token so a copier only ever releases its own lease.
 */

export type CopyResult = {
  generationId: string
  status: GenerationStatus
  transitioned: boolean
  copied: number
  pending: number
  /** False when another finalizer holds the lease or there was nothing to copy. */
  ran: boolean
}

export type CopyOptions = {
  now?: () => Date
  /** The reconciler's timeout: complete on the platform URLs now if copies remain. */
  forceFallback?: boolean
  storage?: MediaStorage
  /**
   * Epoch ms (wall clock) by which every copy of this call has ended: the
   * caller's remaining lifetime. COPY_DEFAULT_BUDGET_MS from now when
   * unset, and never more than COPY_MAX_MS.
   */
  deadline?: number
}

/**
 * Records Higgsfield's completed outputs on the run (still `in_progress`):
 * each keeps its platform URL as `sourceUrl` until the copy. Idempotent:
 * only the first finalizer records them. False when nothing was recorded.
 */
export async function recordCompletion(
  doc: Pick<GenerationDocument, "_id">,
  result: HfResult,
  now: Date
): Promise<boolean> {
  const { generations } = await getCollections()
  const outputs: GenerationOutput[] = result.outputs.map((output) => ({
    kind: output.kind,
    url: output.url,
    sourceUrl: output.url,
    ...(output.contentType ? { contentType: output.contentType } : {}),
    ...(output.index !== undefined ? { index: output.index } : {}),
  }))
  const updated = await generations.updateOne(
    {
      _id: doc._id,
      status: NOT_TERMINAL,
      hfCompletedAt: { $exists: false },
    },
    {
      $set: {
        status: "in_progress",
        hfStatus: result.status,
        hfCompletedAt: now,
        outputs,
        updatedAt: now,
        checkedAt: now,
        ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}),
        ...(result.errors.length > 0
          ? { batchErrors: result.errors.length }
          : {}),
        ...(result.artifacts.length > 0
          ? { artifacts: result.artifacts.map((artifact) => artifact.field) }
          : {}),
      },
      $unset: { hfNotFound: "", lookFailures: "" },
    }
  )
  if (result.artifacts.length > 0)
    console.info("[generation] extra artifacts not copied", {
      generationId: doc._id,
      fields: result.artifacts.map((artifact) => artifact.field),
    })
  return updated.modifiedCount === 1
}

/**
 * Copies every output that is not copied yet, then completes the run when
 * all are ours (or past the grace period, on the platform URLs). Safe to
 * call from any number of finalizers at once.
 */
export async function copyOutputs(
  generationId: string,
  options: CopyOptions = {}
): Promise<CopyResult> {
  const now = options.now ?? (() => new Date())
  const forceFallback = options.forceFallback ?? false
  const { generations } = await getCollections()
  const leaseStart = now()
  const token = randomUUID()
  const doc = await generations.findOneAndUpdate(
    {
      _id: generationId,
      hfCompletedAt: { $exists: true },
      deletedAt: { $exists: false },
      $and: [
        {
          $or: [
            { status: NOT_TERMINAL },
            { status: "completed", copyPending: true },
          ],
        },
        {
          $or: [
            { copyLeaseUntil: { $exists: false } },
            { copyLeaseUntil: { $lt: leaseStart } },
          ],
        },
      ],
    },
    {
      $set: {
        copyLeaseUntil: new Date(leaseStart.getTime() + COPY_LEASE_MS),
        copyLeaseToken: token,
      },
    },
    { returnDocument: "after" }
  )
  if (!doc) {
    const current = await generations.findOne(
      { _id: generationId },
      { projection: { status: 1, outputs: 1 } }
    )
    return {
      generationId,
      status: current?.status ?? "failed",
      transitioned: false,
      copied: current?.outputs.filter((o) => o.copiedAt).length ?? 0,
      pending: current?.outputs.filter(isPendingOutput).length ?? 0,
      ran: false,
    }
  }

  let transitioned = false
  let failed = 0
  try {
    // Past the grace period (or at the timeout) the tile shows the result
    // now, on the platform URLs, whatever happens to the copies below.
    if (
      !isTerminalStatus(doc.status) &&
      doc.outputs.some(isPendingOutput) &&
      (forceFallback || graceOver(doc, leaseStart))
    )
      transitioned = await completeOnPlatformUrls(doc, leaseStart)

    let storage: MediaStorage | null = options.storage ?? null
    try {
      storage ??= getStorage()
    } catch (caught) {
      console.error("[generation] media storage unavailable", {
        generationId,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    }
    const started = Date.now()
    const deadline = Math.min(
      options.deadline ?? started + COPY_DEFAULT_BUDGET_MS,
      started + COPY_MAX_MS
    )
    if (!storage) failed++
    else
      for (const [n, output] of doc.outputs.entries()) {
        if (!isPendingOutput(output)) continue
        const remaining = deadline - Date.now()
        // Out of budget: the rest waits for the next copier (not a failure).
        if (remaining < COPY_MIN_MS) break
        if (!(await copyOne(doc, n, output, storage, now, remaining))) failed++
      }
  } finally {
    // Only our own lease: a copier that outlived it must not free another's.
    await generations.updateOne(
      { _id: generationId, copyLeaseToken: token },
      { $unset: { copyLeaseUntil: "", copyLeaseToken: "" } }
    )
  }
  const settled = await settle(generationId, now(), forceFallback, failed)
  return { ...settled, transitioned: transitioned || settled.transitioned }
}

/**
 * Gives up on a run's pending copies (at `expiresAt`, or after the retry
 * cap): the outputs still on platform URLs are marked `unavailable`, the
 * copy queue lets go of the run, and the operator is alerted.
 */
export async function giveUpCopies(
  generationId: string,
  at: Date,
  reason: "expired" | "retries"
): Promise<boolean> {
  const { generations } = await getCollections()
  const result = await generations.updateOne(
    { _id: generationId, copyPending: true },
    {
      $set: {
        "outputs.$[pending].unavailable": true,
        copyGaveUpAt: at,
        updatedAt: at,
      },
      $unset: {
        copyPending: "",
        nextCopyAt: "",
        copyRetries: "",
        copyLeaseUntil: "",
        copyLeaseToken: "",
      },
    },
    { arrayFilters: [{ "pending.copiedAt": { $exists: false } }] }
  )
  if (result.modifiedCount === 1)
    console.error("[generation][alert] output copy given up", {
      generationId,
      reason,
    })
  return result.modifiedCount === 1
}

function isPendingOutput(output: GenerationOutput): boolean {
  return !output.copiedAt && !output.unavailable
}

function graceOver(doc: GenerationDocument, at: Date): boolean {
  const completedAt = doc.hfCompletedAt?.getTime() ?? at.getTime()
  return at.getTime() - completedAt >= COPY_GRACE_MS
}

/** In progress → completed on the platform URLs, with the copies queued. */
async function completeOnPlatformUrls(
  doc: Pick<GenerationDocument, "_id" | "outputs">,
  at: Date
): Promise<boolean> {
  const { generations } = await getCollections()
  const result = await generations.updateOne(
    { _id: doc._id, status: NOT_TERMINAL },
    {
      $set: {
        status: "completed",
        copyPending: true,
        nextCopyAt: at,
        updatedAt: at,
        finishedAt: at,
      },
    }
  )
  if (result.modifiedCount === 1)
    console.error("[generation][alert] completed on platform URLs", {
      generationId: doc._id,
      pending: doc.outputs.filter(isPendingOutput).length,
    })
  return result.modifiedCount === 1
}

/** One output; true when it is ours now. */
async function copyOne(
  doc: GenerationDocument,
  n: number,
  output: GenerationOutput,
  storage: MediaStorage,
  now: () => Date,
  budgetMs: number
): Promise<boolean> {
  const { generations } = await getCollections()
  const source = output.sourceUrl ?? output.url
  try {
    // The stored type follows our extension for the output's kind, never
    // the source's word for it (decision 13.26).
    const key = outputKey(
      doc.userId,
      doc._id,
      n,
      outputExtension(output.contentType, source, output.kind)
    )
    const stored = await storage.putFromUrl({
      key,
      sourceUrl: source,
      kind: output.kind,
      signal: AbortSignal.timeout(budgetMs),
      idleTimeoutMs: COPY_STALL_MS,
      allowUrl: (url) => isAllowedCopySource(url),
    })
    const metadata = mediaMetadata(output.kind, stored.head, doc.settings)
    const written = await generations.updateOne(
      {
        _id: doc._id,
        deletedAt: { $exists: false },
        [`outputs.${n}.copiedAt`]: { $exists: false },
      },
      {
        $set: {
          [`outputs.${n}.url`]: stored.url,
          [`outputs.${n}.r2Key`]: stored.key,
          [`outputs.${n}.bytes`]: stored.bytes,
          [`outputs.${n}.contentType`]: stored.contentType,
          [`outputs.${n}.copiedAt`]: now(),
          ...Object.fromEntries(
            Object.entries(metadata).map(([field, value]) => [
              `outputs.${n}.${field}`,
              value,
            ])
          ),
        },
      }
    )
    if (written.matchedCount === 0) {
      // Deleted while we copied: the purge has run, so drop our object too.
      const current = await generations.findOne(
        { _id: doc._id },
        { projection: { deletedAt: 1 } }
      )
      if (!current || current.deletedAt)
        await storage.deleteObject(stored.key).catch(() => undefined)
    }
    return true
  } catch (caught) {
    // Never the URL: only which output and why (decision 8.4).
    console.error("[generation] output copy failed", {
      generationId: doc._id,
      output: n,
      reason:
        caught instanceof StorageCopyError
          ? caught.message
          : caught instanceof Error
            ? caught.name
            : typeof caught,
    })
    await generations.updateOne(
      { _id: doc._id },
      { $inc: { [`outputs.${n}.copyAttempts`]: 1 } }
    )
    return false
  }
}

/**
 * After a copy round: completes the run once every output is ours, falls
 * back to the platform URLs past the grace period, and schedules the next
 * retry of a completed run's pending copies (exponential backoff after a
 * failed round, the next tick after a round that only ran out of time).
 */
async function settle(
  generationId: string,
  at: Date,
  forceFallback: boolean,
  failed: number
): Promise<CopyResult> {
  const { generations } = await getCollections()
  const doc = await generations.findOne({ _id: generationId })
  if (!doc)
    return {
      generationId,
      status: "failed",
      transitioned: false,
      copied: 0,
      pending: 0,
      ran: true,
    }
  const copied = doc.outputs.filter((output) => output.copiedAt).length
  const pending = doc.outputs.filter(isPendingOutput).length
  const base = { generationId, copied, pending, ran: true }
  const queueDone = {
    copyPending: "",
    nextCopyAt: "",
    copyRetries: "",
  } as const

  if (pending === 0) {
    if (!isTerminalStatus(doc.status)) {
      const result = await generations.updateOne(
        { _id: generationId, status: NOT_TERMINAL },
        {
          $set: { status: "completed", updatedAt: at, finishedAt: at },
          $unset: queueDone,
        }
      )
      return {
        ...base,
        status: "completed",
        transitioned: result.modifiedCount === 1,
      }
    }
    if (doc.copyPending)
      await generations.updateOne(
        { _id: generationId },
        { $unset: queueDone, $set: { updatedAt: at } }
      )
    return { ...base, status: doc.status, transitioned: false }
  }

  if (!isTerminalStatus(doc.status)) {
    // The grace period ran out during this round.
    if (forceFallback || graceOver(doc, at)) {
      const transitioned = await completeOnPlatformUrls(doc, at)
      return { ...base, status: "completed", transitioned }
    }
    return { ...base, status: doc.status, transitioned: false }
  }

  if (doc.status === "completed" && doc.copyPending && !doc.deletedAt) {
    const retries = (doc.copyRetries ?? 0) + (failed > 0 ? 1 : 0)
    if (retries >= COPY_RETRY.maxRetries)
      await giveUpCopies(generationId, at, "retries")
    else
      await generations.updateOne(
        { _id: generationId, copyPending: true },
        {
          $set: {
            nextCopyAt: new Date(
              at.getTime() + (failed > 0 ? backoffMs(retries, COPY_RETRY) : 0)
            ),
            ...(retries > 0 ? { copyRetries: retries } : {}),
          },
        }
      )
  }
  return { ...base, status: doc.status, transitioned: false }
}

/**
 * Dimensions and duration (brief §7): image-size on the first bytes of an
 * image; the requested aspect ratio and resolution for a video; the
 * requested duration for video and audio.
 */
export function mediaMetadata(
  kind: GenerationOutput["kind"],
  head: Uint8Array,
  settings: Record<string, unknown>
): Partial<Pick<GenerationOutput, "width" | "height" | "durationSec">> {
  if (kind === "image") {
    try {
      const size = imageSize(head)
      if (!size.width || !size.height) return {}
      const rotated = size.orientation !== undefined && size.orientation >= 5
      return rotated
        ? { width: size.height, height: size.width }
        : { width: size.width, height: size.height }
    } catch {
      return {}
    }
  }
  const duration = Number(settings.duration)
  const durationSec =
    Number.isFinite(duration) && duration > 0 ? duration : undefined
  if (kind === "audio") return durationSec ? { durationSec } : {}
  return {
    ...videoDimensions(settings),
    ...(durationSec ? { durationSec } : {}),
  }
}

const SHORT_SIDE: Readonly<Record<string, number>> = {
  "360p": 360,
  "480p": 480,
  "540p": 540,
  "720p": 720,
  "768p": 768,
  "1080p": 1080,
  "1440p": 1440,
  "2k": 1440,
  "4k": 2160,
}

function videoDimensions(
  settings: Record<string, unknown>
): Partial<Pick<GenerationOutput, "width" | "height">> {
  const aspect = aspectFromSettings(settings)
  const resolution =
    typeof settings.resolution === "string"
      ? SHORT_SIDE[settings.resolution.toLowerCase()]
      : undefined
  const raw = settings.aspectRatio ?? settings.aspect_ratio ?? settings.ratio
  if (!resolution || typeof raw !== "string" || !/[:x/]/.test(raw)) return {}
  const width = aspect >= 1 ? Math.round(resolution * aspect) : resolution
  const height = aspect >= 1 ? resolution : Math.round(resolution / aspect)
  // Even pixel counts, as encoders produce.
  return { width: width - (width % 2), height: height - (height % 2) }
}
