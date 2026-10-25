import "server-only"

import type { ProviderId } from "@/generation/catalog/platforms"
import { getCollections } from "@/lib/db/collections"
import type {
  GenerationDocument,
  GenerationOutput,
  GenerationStatus,
  TokenUsage,
} from "@/lib/db/schemas"
import { getProvider, storedInputReader } from "@/lib/providers"
import {
  alertProviderOperator,
  isProviderRefusal,
  providerUserMessage,
  ProviderError,
} from "@/lib/providers/http"
import type {
  InputReader,
  Provider,
  ProviderOutput,
  ProviderResult,
} from "@/lib/providers/types"
import { getStorage, type MediaStorage } from "@/lib/storage"
import { outputExtension, outputKey } from "@/lib/storage/keys"

import { COPY_STALL_MS } from "./config"
import { isAllowedCopySource } from "./media"
import { GENERATION_MESSAGES } from "./messages"
import { mediaMetadata } from "./outputs"
import { settleTokenReserve } from "./settle"
import { failGeneration, NOT_TERMINAL } from "./transitions"

/**
 * Runs on a direct provider (decision 13.33), inside the same lifecycle as
 * Higgsfield runs: submitGeneration prices, debits and inserts the run as
 * `pending_submit` in one transaction exactly as before, then hands it here
 * (after the response, lib/generations/defer.ts).
 *
 * - **One call per run** (our own dedupe; none of the providers documents
 *   an idempotency key): the run is claimed `pending_submit → in_progress`
 *   with a conditional update, and only the claimer calls the provider.
 *   The reconciler's resubmit of a run left `pending_submit` (the process
 *   died before the deferred call) goes through the same claim.
 * - **Synchronous answers** (every shipped model) finish the run at once:
 *   the outputs are written straight to our storage and the run completes
 *   on our URLs; a provider URL is never stored. A refusal is `nsfw` (free,
 *   refunded, "Blocked by content filter"); any other failure, a timeout
 *   included, is `failed` and refunded, because a synchronous call cannot
 *   be looked up again (the operator is alerted when the provider may have
 *   billed it).
 * - **Long-running operations** (`accepted`): the operation id is kept as
 *   `hfRequestId`, and finalizeGeneration polls it through the adapter's
 *   `status` under the reconciler's timeouts and hard cap.
 */

/** A synchronous call (retries included) ends by then, inside the route's 300 s. */
export const PROVIDER_DEADLINE_MS = 250_000

export type ProviderRunDeps = {
  provider?: Provider
  storage?: MediaStorage
  readInput?: InputReader
  now?: () => Date
  /** The caller's remaining lifetime (the reconciler's tick is 60 s). */
  deadlineMs?: number
}

export type ProviderRunDoc = GenerationDocument & { platform: ProviderId }

export function isProviderRun(
  doc: Pick<GenerationDocument, "platform">
): doc is Pick<GenerationDocument, "platform"> & { platform: ProviderId } {
  return doc.platform !== undefined
}

/**
 * Claims a `pending_submit` provider run and makes its one call. Returns
 * "skipped" when another caller holds it (or it is no longer pending).
 */
export async function startProviderRun(
  generationId: string,
  deps: ProviderRunDeps = {}
): Promise<"done" | "accepted" | "skipped"> {
  const { generations } = await getCollections()
  const now = deps.now?.() ?? new Date()
  const claimed = await generations.findOneAndUpdate(
    {
      _id: generationId,
      status: "pending_submit",
      platform: { $exists: true },
      deletedAt: { $exists: false },
    },
    {
      $set: {
        status: "in_progress",
        hfStatus: "in_progress",
        updatedAt: now,
        "submission.lastAttemptAt": now,
      },
      $unset: { "submission.nextAttemptAt": "" },
    },
    { returnDocument: "after" }
  )
  if (!claimed || !claimed.platform || !claimed.submission) return "skipped"
  const doc = claimed as ProviderRunDoc

  let outcome
  try {
    const provider = deps.provider ?? getProvider(doc.platform)
    outcome = await provider.submit(doc.modelPath, doc.submission!.body, {
      idempotencyKey: doc._id,
      readInput: deps.readInput ?? storedInputReader(doc.platform),
      deadlineMs: Math.min(
        PROVIDER_DEADLINE_MS,
        deps.deadlineMs ?? PROVIDER_DEADLINE_MS
      ),
    })
  } catch (caught) {
    alertProviderOperator(caught, {
      generationId: doc._id,
      path: doc.modelPath,
    })
    if (!isProviderRefusal(caught))
      // A timeout or a lost answer may still have been billed to us.
      console.error("[generation][alert] provider call unclear; refunded", {
        generationId: doc._id,
        path: doc.modelPath,
        kind: caught instanceof ProviderError ? caught.kind : "error",
        status: caught instanceof ProviderError ? caught.status : 0,
      })
    else
      console.error("[generation] provider refused the request", {
        generationId: doc._id,
        path: doc.modelPath,
        status: caught instanceof ProviderError ? caught.status : 0,
        ...(caught instanceof ProviderError && caught.code
          ? { code: caught.code }
          : {}),
      })
    await failGeneration(doc, "failed", messageFor(caught))
    return "done"
  }

  if (outcome.kind === "accepted") {
    await generations.updateOne(
      { _id: doc._id, status: NOT_TERMINAL, hfRequestId: { $exists: false } },
      {
        $set: {
          hfRequestId: outcome.requestId,
          hfStatus: "queued",
          updatedAt: deps.now?.() ?? new Date(),
        },
      }
    )
    return "accepted"
  }
  await settleProviderResult(doc, outcome.result, deps)
  return "done"
}

/**
 * finalizeGeneration's step for a long-running provider operation: one
 * status look through the adapter. Throws (a ProviderError) when the
 * provider cannot be reached, so the caller counts a failed look.
 */
export async function pollProviderRun(
  doc: ProviderRunDoc,
  deps: ProviderRunDeps & { timeoutMs?: number } = {}
): Promise<{ status: GenerationStatus; transitioned: boolean }> {
  const provider = deps.provider ?? getProvider(doc.platform)
  if (!provider.status || !doc.hfRequestId)
    return { status: doc.status, transitioned: false }
  const result = await provider.status(doc.hfRequestId, {
    ...(deps.timeoutMs ? { timeoutMs: deps.timeoutMs } : {}),
  })
  const transitioned = await settleProviderResult(doc, result, deps)
  const { generations } = await getCollections()
  const current = await generations.findOne(
    { _id: doc._id },
    { projection: { status: 1 } }
  )
  return { status: current?.status ?? doc.status, transitioned }
}

/** One provider answer → the run's next state. True when it closed the run. */
export async function settleProviderResult(
  doc: ProviderRunDoc,
  result: ProviderResult,
  deps: ProviderRunDeps = {}
): Promise<boolean> {
  const now = deps.now?.() ?? new Date()
  switch (result.status) {
    case "queued":
    case "in_progress": {
      const { generations } = await getCollections()
      await generations.updateOne(
        { _id: doc._id, status: NOT_TERMINAL },
        {
          $set: {
            status: result.status,
            hfStatus: result.status,
            checkedAt: now,
            ...(result.status !== doc.status ? { updatedAt: now } : {}),
          },
          $unset: { lookFailures: "" },
        }
      )
      return false
    }
    case "nsfw": {
      console.info("[generation] provider content filter", {
        generationId: doc._id,
        ...(result.code ? { code: result.code } : {}),
      })
      const { transitioned } = await failGeneration(
        doc,
        "nsfw",
        GENERATION_MESSAGES.blocked,
        { hfStatus: "nsfw" }
      )
      return transitioned
    }
    case "canceled":
      return (
        await failGeneration(doc, "canceled", GENERATION_MESSAGES.canceled, {
          hfStatus: "canceled",
        })
      ).transitioned
    case "failed":
      console.error("[generation] provider run failed", {
        generationId: doc._id,
        ...(result.code ? { code: result.code } : {}),
      })
      return (
        await failGeneration(
          doc,
          "failed",
          result.error ?? GENERATION_MESSAGES.failed,
          { hfStatus: "failed" }
        )
      ).transitioned
    case "completed": {
      if (result.outputs.length === 0) {
        console.error("[generation][alert] provider completed without media", {
          generationId: doc._id,
          path: doc.modelPath,
        })
        return (
          await failGeneration(doc, "failed", GENERATION_MESSAGES.noMedia, {
            hfStatus: "completed",
          })
        ).transitioned
      }
      return storeProviderOutputs(doc, result.outputs, deps, result.usage)
    }
  }
}

/**
 * Writes every output to our storage at `u/{userId}/{generationId}/{n}.{ext}`
 * and completes the run on our URLs, in one conditional update. Storage
 * that fails leaves the user nothing, so the run fails and is refunded.
 */
async function storeProviderOutputs(
  doc: ProviderRunDoc,
  outputs: readonly ProviderOutput[],
  deps: ProviderRunDeps,
  usage?: TokenUsage
): Promise<boolean> {
  const { generations } = await getCollections()
  const now = deps.now ?? (() => new Date())
  let storage: MediaStorage
  try {
    storage = deps.storage ?? getStorage()
  } catch {
    console.error("[generation][alert] media storage unavailable", {
      generationId: doc._id,
    })
    return (await failGeneration(doc, "failed", GENERATION_MESSAGES.failed))
      .transitioned
  }
  const stored: GenerationOutput[] = []
  try {
    for (const [n, output] of outputs.entries()) {
      const source = "url" in output ? output.url : undefined
      const key = outputKey(
        doc.userId,
        doc._id,
        n,
        outputExtension(output.contentType, source, output.kind)
      )
      const object = await withOneRetry(() =>
        "bytes" in output
          ? storage.putBytes({
              key,
              bytes: output.bytes,
              signal: AbortSignal.timeout(60_000),
            })
          : storage.putFromUrl({
              key,
              sourceUrl: output.url,
              kind: output.kind,
              signal: AbortSignal.timeout(120_000),
              idleTimeoutMs: COPY_STALL_MS,
              allowUrl: (url) => isAllowedCopySource(url),
            })
      )
      stored.push({
        kind: output.kind,
        url: object.url,
        r2Key: object.key,
        bytes: object.bytes,
        contentType: object.contentType,
        copiedAt: now(),
        ...mediaMetadata(output.kind, object.head, doc.settings),
      })
    }
  } catch (caught) {
    await removeObjects(storage, stored)
    console.error("[generation][alert] provider output could not be stored", {
      generationId: doc._id,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return (await failGeneration(doc, "failed", GENERATION_MESSAGES.failed))
      .transitioned
  }
  const at = now()
  const written = await generations.updateOne(
    { _id: doc._id, status: NOT_TERMINAL, deletedAt: { $exists: false } },
    {
      $set: {
        status: "completed",
        hfStatus: "completed",
        hfCompletedAt: at,
        outputs: stored,
        updatedAt: at,
        checkedAt: at,
        finishedAt: at,
      },
      $unset: { lookFailures: "", hfNotFound: "" },
    }
  )
  if (written.modifiedCount === 1) {
    // A token reserve settles on the reported usage (decision 13.36). A
    // failure leaves the reserve charged (never more) and is alerted.
    await settleTokenReserve(doc._id, usage, at).catch((caught: unknown) => {
      console.error("[billing][alert] token reserve settle failed", {
        generationId: doc._id,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    })
    return true
  }
  // Closed (timed out and refunded) or deleted meanwhile: drop our copies.
  await removeObjects(storage, stored)
  console.error("[generation][alert] provider finished after the run closed", {
    generationId: doc._id,
  })
  return false
}

async function withOneRetry<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  } catch {
    return task()
  }
}

async function removeObjects(
  storage: MediaStorage,
  outputs: readonly GenerationOutput[]
): Promise<void> {
  for (const output of outputs)
    if (output.r2Key)
      await storage.deleteObject(output.r2Key).catch(() => undefined)
}

function messageFor(caught: unknown): string {
  return caught instanceof ProviderError || isProviderRefusal(caught)
    ? providerUserMessage(caught)
    : GENERATION_MESSAGES.unavailable
}
