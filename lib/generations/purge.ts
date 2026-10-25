import "server-only"

import { getCollections } from "@/lib/db/collections"
import { higgsfield, type HiggsfieldClient } from "@/lib/higgsfield/client"
import { getStorage, type MediaStorage } from "@/lib/storage"
import { userPrefix } from "@/lib/storage/keys"

import { backoffMs, PURGE_RETRY } from "./config"

/**
 * After a user deletes a generation (a soft delete, decision 13.22), its
 * storage objects go and Higgsfield is asked to delete the request data
 * (`DELETE /requests/{id}`, decision 8.8). Best effort: whatever fails stays
 * `purgePending`, and the reconciler retries it with exponential backoff
 * (`nextPurgeAt`, PURGE_RETRY), so a purge that keeps failing never starves
 * the others; the operator is alerted once it has failed PURGE_RETRY.alertAfter
 * times. Only keys under the owner's own prefix are ever deleted, and a
 * deleted run leaves the copy queue for good.
 */

export type PurgeOutcome = "purged" | "pending" | "missing"

export async function purgeGeneration(
  generationId: string,
  deps: {
    client?: HiggsfieldClient
    storage?: MediaStorage
    now?: () => Date
  } = {}
): Promise<PurgeOutcome> {
  const { generations } = await getCollections()
  const doc = await generations.findOne({
    _id: generationId,
    deletedAt: { $exists: true },
  })
  if (!doc) return "missing"
  if (doc.purgedAt) return "purged"
  let done = true

  const prefix = userPrefix(doc.userId)
  const keys = doc.outputs
    .map((output) => output.r2Key)
    .filter((key): key is string => Boolean(key?.startsWith(prefix)))
  if (keys.length > 0) {
    try {
      const storage = deps.storage ?? getStorage()
      for (const key of keys) await storage.deleteObject(key)
    } catch (caught) {
      done = false
      console.error("[generation] could not delete stored outputs", {
        generationId,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    }
  }

  // Direct providers keep nothing we could delete (Gemini runs with
  // `store: false`; the others document no stored request), decision 13.33.
  if (doc.hfRequestId && !doc.platform) {
    try {
      const client = deps.client ?? higgsfield()
      const outcome = await client.deleteRequest(doc.hfRequestId, {
        attempts: 2,
        timeoutMs: 5000,
      })
      if (outcome === "running") done = false
    } catch (caught) {
      done = false
      console.error("[generation] platform delete failed", {
        generationId,
        requestId: doc.hfRequestId,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    }
  }

  const now = deps.now?.() ?? new Date()
  const copyQueue = {
    copyPending: "",
    nextCopyAt: "",
    copyRetries: "",
    copyLeaseUntil: "",
    copyLeaseToken: "",
  } as const
  if (done) {
    await generations.updateOne(
      { _id: generationId },
      {
        $set: { purgedAt: now },
        $unset: {
          purgePending: "",
          nextPurgeAt: "",
          purgeAttempts: "",
          ...copyQueue,
        },
      }
    )
    return "purged"
  }
  const attempts = (doc.purgeAttempts ?? 0) + 1
  await generations.updateOne(
    { _id: generationId },
    {
      $set: {
        purgePending: true,
        purgeAttempts: attempts,
        nextPurgeAt: new Date(now.getTime() + backoffMs(attempts, PURGE_RETRY)),
      },
      $unset: copyQueue,
    }
  )
  if (attempts === PURGE_RETRY.alertAfter)
    console.error("[generation][alert] purge keeps failing", {
      generationId,
      requestId: doc.hfRequestId,
      attempts,
    })
  return "pending"
}
