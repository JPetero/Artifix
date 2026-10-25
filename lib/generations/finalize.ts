import "server-only"

import { getCollections } from "@/lib/db/collections"
import {
  isTerminalStatus,
  type GenerationDocument,
  type GenerationStatus,
} from "@/lib/db/schemas"
import { higgsfield, type HiggsfieldClient } from "@/lib/higgsfield/client"
import { alertOperator, HiggsfieldError } from "@/lib/higgsfield/errors"
import type { HfResult } from "@/lib/higgsfield/types"

import { LOST_AFTER_NOT_FOUND } from "./config"
import { GENERATION_MESSAGES } from "./messages"
import { copyOutputs, recordCompletion, type CopyOptions } from "./outputs"
import {
  isProviderRun,
  pollProviderRun,
  type ProviderRunDeps,
  type ProviderRunDoc,
} from "./provider-run"
import { failGeneration, NOT_TERMINAL } from "./transitions"

/**
 * finalizeGeneration (brief §7 Finalize): the one idempotent function the
 * webhook, the reconciler and a user's refresh all call. It always
 * re-fetches the status from Higgsfield with our key and acts on that,
 * never on a webhook payload (decision 13.4).
 *
 * - queued / in_progress: the status is updated, nothing else.
 * - completed: the outputs are recorded, copied to storage (now, or by the
 *   caller's deferred `copyOutputs` when `copy: "defer"`), and the run
 *   completes once they are ours (outputs.ts).
 * - failed / nsfw / canceled: the run fails with a readable message and its
 *   credits are refunded, in one transaction (transitions.ts).
 * - an unknown status: kept as `hfStatus`, treated as still running, alert.
 * - a 404 from Higgsfield ("not found or another account"): counted. Only
 *   once it persists (LOST_AFTER_NOT_FOUND: 3 looks over 3 minutes) is the
 *   request taken as gone (not charged), and the run failed and refunded.
 *
 * Transient problems (network, 5xx, our credentials) throw FinalizeError,
 * which the webhook answers with 503 so Higgsfield retries.
 */

export type FinalizeRef = { requestId: string } | { generationId: string }

export type FinalizeOptions = {
  /** "inline" (default) copies outputs now; "defer" leaves that to the caller. */
  copy?: "inline" | "defer"
  client?: HiggsfieldClient
  now?: () => Date
  /** Per-attempt status timeout (the webhook keeps it short). */
  timeoutMs?: number
  attempts?: number
  /** Epoch ms by which an inline copy must end (the caller's lifetime). */
  copyDeadline?: number
  /** Direct-provider runs (tests inject the adapter). */
  provider?: ProviderRunDeps
}

export type FinalizeResult = {
  generationId: string
  status: GenerationStatus
  /** True when this call moved the run into a terminal state. */
  transitioned: boolean
  /** True when outputs still need `copyOutputs` (copy: "defer"). */
  copyQueued: boolean
  /** True when Higgsfield answered 404 for the request on this look. */
  notFound?: boolean
}

export class FinalizeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "FinalizeError"
  }
}

export async function finalizeGeneration(
  ref: FinalizeRef,
  options: FinalizeOptions = {}
): Promise<FinalizeResult | null> {
  const now = options.now ?? (() => new Date())
  const inline = (options.copy ?? "inline") === "inline"
  const copyOptions = {
    now,
    ...(options.copyDeadline !== undefined
      ? { deadline: options.copyDeadline }
      : {}),
  }
  const { generations } = await getCollections()
  const doc = await generations.findOne(
    "generationId" in ref
      ? { _id: ref.generationId }
      : { hfRequestId: ref.requestId }
  )
  if (!doc) return null
  const unchanged = (
    status: GenerationStatus = doc.status
  ): FinalizeResult => ({
    generationId: doc._id,
    status,
    transitioned: false,
    copyQueued: false,
  })

  if (isTerminalStatus(doc.status)) {
    if (doc.status === "completed" && doc.copyPending && !doc.deletedAt) {
      if (!inline) return { ...unchanged(), copyQueued: true }
      await copyOutputs(doc._id, copyOptions)
    }
    return unchanged()
  }
  // Never accepted (or the receipt was lost): the reconciler resubmits it.
  // A synchronous provider call has no id either: nothing to look up.
  if (!doc.hfRequestId) return unchanged()
  if (isProviderRun(doc)) {
    // A long-running provider operation (decision 13.33): one look
    // through its adapter; its outputs are stored as it completes.
    try {
      const polled = await pollProviderRun(doc as ProviderRunDoc, {
        ...options.provider,
        now,
        ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      })
      return { ...unchanged(polled.status), transitioned: polled.transitioned }
    } catch (caught) {
      console.error("[generation] provider status unavailable", {
        generationId: doc._id,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
      throw new FinalizeError("provider status unavailable")
    }
  }
  // Higgsfield already finished; only our copy is outstanding.
  if (doc.hfCompletedAt) return copyStep(doc, inline, copyOptions)

  let result: HfResult
  try {
    const client = options.client ?? higgsfield()
    result = await client.status(doc.hfStatusUrl ?? doc.hfRequestId, {
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.attempts ? { attempts: options.attempts } : {}),
    })
  } catch (caught) {
    if (
      caught instanceof HiggsfieldError &&
      caught.kind === "http" &&
      caught.status === 404
    )
      return notFound(doc, now())
    alertOperator(caught, { generationId: doc._id, requestId: doc.hfRequestId })
    throw new FinalizeError(
      caught instanceof HiggsfieldError
        ? `status unavailable (${caught.kind} ${caught.status})`
        : "status unavailable"
    )
  }

  const at = now()
  switch (result.known) {
    case null: {
      console.error("[generation][alert] unknown Higgsfield status", {
        generationId: doc._id,
        requestId: doc.hfRequestId,
        status: result.status.slice(0, 40),
      })
      await generations.updateOne(
        { _id: doc._id, status: NOT_TERMINAL },
        {
          $set: { hfStatus: result.status.slice(0, 100), checkedAt: at },
          $unset: { hfNotFound: "", lookFailures: "" },
        }
      )
      return unchanged()
    }
    case "queued":
    case "in_progress": {
      await generations.updateOne(
        {
          _id: doc._id,
          status: NOT_TERMINAL,
          hfCompletedAt: { $exists: false },
        },
        {
          $set: {
            status: result.known,
            hfStatus: result.status,
            checkedAt: at,
            ...(result.known !== doc.status ? { updatedAt: at } : {}),
          },
          $unset: { hfNotFound: "", lookFailures: "" },
        }
      )
      return unchanged(result.known)
    }
    case "completed": {
      if (result.outputs.length === 0) {
        // Nothing we recognise as media: the operator needs the shape (field
        // names only) to tell a new output format from an empty result.
        console.error(
          "[generation][alert] completed without recognised media",
          {
            generationId: doc._id,
            requestId: doc.hfRequestId,
            model: doc.modelPath,
            mediaKeys: result.mediaKeys,
            ...(result.artifacts.length > 0
              ? {
                  artifacts: result.artifacts.map((artifact) => artifact.field),
                }
              : {}),
          }
        )
        const { transitioned } = await failGeneration(
          doc,
          "failed",
          result.error ?? GENERATION_MESSAGES.noMedia,
          { hfStatus: result.status }
        )
        return { ...unchanged("failed"), transitioned }
      }
      await recordCompletion(doc, result, at)
      return copyStep(doc, inline, copyOptions)
    }
    case "failed":
    case "nsfw":
    case "canceled": {
      const message =
        result.known === "nsfw"
          ? GENERATION_MESSAGES.blocked
          : result.known === "canceled"
            ? GENERATION_MESSAGES.canceled
            : (result.error ?? GENERATION_MESSAGES.failed)
      const { transitioned } = await failGeneration(
        doc,
        result.known,
        message,
        {
          hfStatus: result.status,
          ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}),
        }
      )
      const current = transitioned
        ? result.known
        : ((
            await generations.findOne(
              { _id: doc._id },
              { projection: { status: 1 } }
            )
          )?.status ?? result.known)
      return { ...unchanged(current), transitioned }
    }
  }
}

/**
 * A status 404: "not found or another account" (docs/higgsfield-api.md §6).
 * One can be a lagging replica and many at once a rotated key, so the run
 * is failed as lost only once the 404 persists (LOST_AFTER_NOT_FOUND).
 */
async function notFound(
  doc: GenerationDocument,
  at: Date
): Promise<FinalizeResult> {
  const { generations } = await getCollections()
  const count = (doc.hfNotFound?.count ?? 0) + 1
  const since = doc.hfNotFound?.since ?? at
  const base = {
    generationId: doc._id,
    transitioned: false,
    copyQueued: false,
    notFound: true,
  }
  if (
    count < LOST_AFTER_NOT_FOUND.looks ||
    at.getTime() - since.getTime() < LOST_AFTER_NOT_FOUND.ms
  ) {
    await generations.updateOne(
      { _id: doc._id, status: NOT_TERMINAL },
      { $set: { hfNotFound: { count, since }, checkedAt: at } }
    )
    console.warn("[generation] request not found at Higgsfield", {
      generationId: doc._id,
      requestId: doc.hfRequestId,
      count,
    })
    return { ...base, status: doc.status }
  }
  console.error("[generation][alert] request not found at Higgsfield", {
    generationId: doc._id,
    requestId: doc.hfRequestId,
    count,
    sinceMs: at.getTime() - since.getTime(),
  })
  const { transitioned } = await failGeneration(
    doc,
    "failed",
    GENERATION_MESSAGES.lost
  )
  const current = transitioned
    ? "failed"
    : ((
        await generations.findOne(
          { _id: doc._id },
          { projection: { status: 1 } }
        )
      )?.status ?? doc.status)
  return { ...base, status: current, transitioned }
}

async function copyStep(
  doc: Pick<GenerationDocument, "_id">,
  inline: boolean,
  copyOptions: CopyOptions
): Promise<FinalizeResult> {
  if (!inline)
    return {
      generationId: doc._id,
      status: "in_progress",
      transitioned: false,
      copyQueued: true,
    }
  const copy = await copyOutputs(doc._id, copyOptions)
  return {
    generationId: doc._id,
    status: copy.status,
    transitioned: copy.transitioned,
    copyQueued: false,
  }
}
