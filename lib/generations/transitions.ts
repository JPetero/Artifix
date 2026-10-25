import "server-only"

import type { ClientSession } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import { getMongoClient } from "@/lib/db/mongo"
import { TERMINAL_STATUSES, type GenerationDocument } from "@/lib/db/schemas"
import type { HfSubmitReceipt } from "@/lib/higgsfield/types"

import { refundGeneration } from "./credits"
import { withRefundNote } from "./messages"

/**
 * State transitions (brief §7 Finalize step 4). Every move into a terminal
 * state is a conditional update on "not terminal yet", so of any number of
 * concurrent finalizers (webhook, reconciler, cancel, refresh) exactly one
 * acts. A refund is written in the same transaction as the transition that
 * earns it, and the ledger's unique index keeps it single even then.
 */

export const NOT_TERMINAL = { $nin: [...TERMINAL_STATUSES] }

export type FailureStatus = "failed" | "nsfw" | "canceled"

/** Runs `body` in a snapshot transaction with majority writes; retries transient errors. */
export async function withTransaction<T>(
  body: (session: ClientSession) => Promise<T>
): Promise<T> {
  const client = await getMongoClient()
  const session = client.startSession()
  try {
    const outcome: { ran: boolean; value?: T } = { ran: false }
    await session.withTransaction(
      async () => {
        // A retried attempt overwrites what an aborted one produced.
        outcome.value = await body(session)
        outcome.ran = true
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
      }
    )
    if (!outcome.ran) throw new Error("Transaction did not run.")
    return outcome.value as T
  } finally {
    await session.endSession()
  }
}

/**
 * Moves a run into `failed`, `nsfw` or `canceled` and refunds its debit, in
 * one transaction. `message` is the tile text; " Credits refunded." is added
 * when the run cost credits. `transitioned` is false when another finalizer
 * got there first (and then nothing is refunded here). A run Higgsfield
 * already completed (`hfCompletedAt`) is never failed: a completion racing a
 * timeout or a cancel wins (decision 13.26).
 */
export async function failGeneration(
  doc: Pick<GenerationDocument, "_id" | "cost">,
  status: FailureStatus,
  message: string,
  extra: Partial<Pick<GenerationDocument, "hfStatus" | "expiresAt">> = {}
): Promise<{ transitioned: boolean }> {
  const { generations } = await getCollections()
  return withTransaction(async (session) => {
    const now = new Date()
    const result = await generations.updateOne(
      {
        _id: doc._id,
        status: NOT_TERMINAL,
        hfCompletedAt: { $exists: false },
      },
      {
        $set: {
          status,
          error: withRefundNote(message, doc.cost),
          updatedAt: now,
          finishedAt: now,
          ...extra,
        },
        $unset: {
          copyLeaseUntil: "",
          copyLeaseToken: "",
          copyPending: "",
          nextCopyAt: "",
          copyRetries: "",
          lookFailures: "",
          hfNotFound: "",
          "submission.nextAttemptAt": "",
        },
      },
      { session }
    )
    const transitioned = result.modifiedCount === 1
    if (transitioned && doc.cost > 0) await refundGeneration(session, doc._id)
    return { transitioned }
  })
}

export type AcceptOutcome = "recorded" | "orphaned" | "conflict" | "missing"

/**
 * Records Higgsfield's receipt on a `pending_submit` run: `queued`, with the
 * request id and the receipt's URLs. When the run is no longer pending (it
 * timed out and was refunded meanwhile), the request id is still kept for
 * traceability and the caller cancels the orphaned platform job.
 */
export async function recordAccepted(
  generationId: string,
  receipt: Pick<
    HfSubmitReceipt,
    "requestId" | "status" | "statusUrl" | "cancelUrl"
  >
): Promise<AcceptOutcome> {
  const { generations } = await getCollections()
  const urls = {
    ...(receipt.statusUrl ? { hfStatusUrl: receipt.statusUrl } : {}),
    ...(receipt.cancelUrl ? { hfCancelUrl: receipt.cancelUrl } : {}),
  }
  const now = new Date()
  const result = await generations.updateOne(
    { _id: generationId, status: "pending_submit" },
    {
      $set: {
        hfRequestId: receipt.requestId,
        status: "queued",
        hfStatus: receipt.status || "queued",
        updatedAt: now,
        ...urls,
      },
      $unset: { "submission.nextAttemptAt": "", lookFailures: "" },
    }
  )
  if (result.matchedCount === 1) return "recorded"
  const doc = await generations.findOne(
    { _id: generationId },
    { projection: { hfRequestId: 1, status: 1 } }
  )
  if (!doc) return "missing"
  if (doc.hfRequestId)
    return doc.hfRequestId === receipt.requestId ? "recorded" : "conflict"
  await generations.updateOne(
    { _id: generationId, hfRequestId: { $exists: false } },
    { $set: { hfRequestId: receipt.requestId, ...urls } }
  )
  return "orphaned"
}
