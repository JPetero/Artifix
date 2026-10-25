import "server-only"

import { z } from "zod"

import { getCollections } from "@/lib/db/collections"
import {
  isTerminalStatus,
  uuidV4,
  type GenerationDocument,
  type GenerationStatus,
} from "@/lib/db/schemas"
import { higgsfield, type HiggsfieldClient } from "@/lib/higgsfield/client"
import { alertOperator, HiggsfieldError } from "@/lib/higgsfield/errors"
import type { HfCancelOutcome } from "@/lib/higgsfield/types"
import { UserError } from "@/lib/studio/action-result"

import { GENERATION_MESSAGES } from "./messages"
import { isProviderRun } from "./provider-run"
import { failGeneration } from "./transitions"

/**
 * cancelGeneration (brief §3, decision 3.13): POSTs the stored `cancel_url`.
 * 202 → `canceled` and refunded; 400 → "already started" and the run keeps
 * being tracked. Never "stop polling" instead of a platform cancel. A run
 * whose submit outcome is still unclear has no request id to cancel yet.
 */

const cancelInput = z.object({ id: uuidV4 })

export type CanceledGeneration = {
  id: string
  status: GenerationStatus
  error: string | null
}

export async function cancelForUser(
  userId: string,
  data: unknown,
  deps: { client?: HiggsfieldClient } = {}
): Promise<CanceledGeneration> {
  const parsed = cancelInput.safeParse(data)
  if (!parsed.success) throw new UserError(GENERATION_MESSAGES.invalid)
  const { generations } = await getCollections()
  const doc = await generations.findOne({
    _id: parsed.data.id,
    userId,
    deletedAt: { $exists: false },
  })
  if (!doc) throw new UserError(GENERATION_MESSAGES.notFound)
  // A finished run keeps its result: answering ok would let the browser
  // relabel a completed tile "Canceled".
  if (isTerminalStatus(doc.status))
    throw new UserError(GENERATION_MESSAGES.finished)
  if (isProviderRun(doc)) return cancelProviderRun(doc)
  if (!doc.hfRequestId) throw new UserError(GENERATION_MESSAGES.sending)
  if (doc.hfCompletedAt) throw new UserError(GENERATION_MESSAGES.finished)

  let client: HiggsfieldClient
  try {
    client = deps.client ?? higgsfield()
  } catch {
    throw new UserError(GENERATION_MESSAGES.unavailable)
  }
  let outcome: HfCancelOutcome
  try {
    outcome = await client.cancel(doc.hfCancelUrl ?? doc.hfRequestId)
  } catch (caught) {
    alertOperator(caught, { generationId: doc._id, requestId: doc.hfRequestId })
    console.error("[generation] cancel failed", {
      generationId: doc._id,
      requestId: doc.hfRequestId,
      status: caught instanceof HiggsfieldError ? caught.status : "error",
    })
    throw new UserError(
      caught instanceof HiggsfieldError && caught.status === 404
        ? GENERATION_MESSAGES.notFound
        : GENERATION_MESSAGES.cancelFailed
    )
  }

  if (outcome === "already_started") {
    // It is running: say so on the tile's next poll, and keep tracking it.
    await generations.updateOne(
      { _id: doc._id, status: "queued" },
      { $set: { status: "in_progress", updatedAt: new Date() } }
    )
    throw new UserError(GENERATION_MESSAGES.started)
  }

  await failGeneration(doc, "canceled", GENERATION_MESSAGES.canceled, {
    hfStatus: "canceled",
  })
  return currentState(doc._id)
}

/**
 * A direct-provider run (decision 13.33). None of the shipped providers
 * documents a cancel, so only a run whose call has not started yet
 * (`pending_submit`) can be canceled: it is closed and refunded, and the
 * claim that would start its call (`pending_submit → in_progress`) then
 * finds nothing. Once the call runs, it has started.
 */
async function cancelProviderRun(
  doc: Pick<GenerationDocument, "_id" | "cost" | "status">
): Promise<CanceledGeneration> {
  if (doc.status !== "pending_submit")
    throw new UserError(GENERATION_MESSAGES.started)
  const { transitioned } = await failGeneration(
    doc,
    "canceled",
    GENERATION_MESSAGES.canceled,
    { hfStatus: "canceled" }
  )
  const current = await currentState(doc._id)
  if (!transitioned && current.status !== "canceled")
    throw new UserError(
      isTerminalStatus(current.status)
        ? GENERATION_MESSAGES.finished
        : GENERATION_MESSAGES.started
    )
  return current
}

async function currentState(id: string): Promise<CanceledGeneration> {
  const { generations } = await getCollections()
  const current = await generations.findOne(
    { _id: id },
    { projection: { status: 1, error: 1 } }
  )
  return {
    id,
    status: current?.status ?? "canceled",
    error: current?.error ?? null,
  }
}
