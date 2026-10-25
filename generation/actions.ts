"use server"

import { z } from "zod"

import { requireUserId, SIGN_IN_REQUIRED } from "@/lib/auth/current-user"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4 } from "@/lib/db/schemas"
import {
  cancelForUser,
  type CanceledGeneration,
} from "@/lib/generations/cancel"
import { runAfterResponse } from "@/lib/generations/defer"
import { finalizeGeneration, FinalizeError } from "@/lib/generations/finalize"
import { GENERATION_MESSAGES } from "@/lib/generations/messages"
import { copyOutputs } from "@/lib/generations/outputs"
import { readGenerationStatuses } from "@/lib/generations/status"
import {
  submitForUser,
  type SubmittedGeneration,
} from "@/lib/generations/submit"
import { consumeRateLimit, USER_RATE_LIMITS } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import type { GenerationStatusItem } from "@/lib/studio/generation-status"
import { LIBRARY_UNAVAILABLE, runAction } from "@/lib/studio/server-db"

import type { GenerationPlane } from "./catalog/types"

/**
 * The generation server actions (decision 13.5): user-initiated only.
 * Status polling never goes through a server action (Next runs them one at a
 * time per client); the browser polls GET /api/generations/status instead.
 * Every action resolves the session user itself and touches only that
 * user's generations: another user's id answers exactly like a missing one.
 * Model paths and bodies come from the server-side catalog.
 */

export type { SubmittedGeneration } from "@/lib/generations/submit"
export type { CanceledGeneration } from "@/lib/generations/cancel"

export type SubmitGenerationOptions = {
  /** Tags the generation with a project the user owns. */
  projectId?: string
  /**
   * The cost the Generate button showed ("✦ N"). The server always prices
   * the run itself; when its price is higher, the submit is refused with
   * code PRICE_CHANGED instead of charging more than was shown.
   */
  expectedCost?: number
  /**
   * The effect (preset slug) the panel was filled from. Stored on the run
   * only when it is an active effect for the submitted model; otherwise it
   * is ignored.
   */
  presetId?: string
}

/**
 * Validates the plane against the catalog, records and prices the
 * generation, then submits it with the generation id as the Idempotency-Key
 * (lib/generations/submit.ts). Answers with a value, not a throw, so the
 * message survives production.
 */
export async function submitGeneration(
  plane: GenerationPlane,
  options?: SubmitGenerationOptions
): Promise<ActionResult<SubmittedGeneration>> {
  return runAction("generation", async () => {
    const userId = await requireUserId(SIGN_IN_REQUIRED.generate)
    requireDatabase()
    return submitForUser(userId, plane, options)
  })
}

/**
 * Cancels a queued run at Higgsfield ({ id: generationId }). 202 → canceled
 * and refunded; a run that already started answers "already started" and
 * keeps going; a finished one is refused.
 */
export async function cancelGeneration(
  data: unknown
): Promise<ActionResult<CanceledGeneration>> {
  return runAction("generation", async () => {
    const userId = await requireUserId(SIGN_IN_REQUIRED.generate)
    requireDatabase()
    return cancelForUser(userId, data)
  })
}

const refreshInput = z.object({ id: uuidV4 })

/**
 * A user's "check again" on one run ({ id: generationId }): re-fetches its
 * status from Higgsfield and finalizes it, exactly as a webhook would.
 * Rate-limited per user (USER_RATE_LIMITS.refresh). The status call is
 * short and the output copy runs after the response, so the action never
 * holds Generate and Cancel behind it in the client's action queue.
 */
export async function refreshGeneration(
  data: unknown
): Promise<ActionResult<GenerationStatusItem>> {
  return runAction("generation", async () => {
    const userId = await requireUserId(SIGN_IN_REQUIRED.generate)
    requireDatabase()
    const parsed = refreshInput.safeParse(data)
    if (!parsed.success) throw new UserError(GENERATION_MESSAGES.invalid)
    const { items } = await readGenerationStatuses(userId, [parsed.data.id])
    if (items.length === 0) throw new UserError(GENERATION_MESSAGES.notFound)
    if (!(await consumeRateLimit(USER_RATE_LIMITS.refresh, userId)).allowed)
      return items[0]!
    const id = parsed.data.id
    try {
      const result = await finalizeGeneration(
        { generationId: id },
        { copy: "defer", timeoutMs: 5000, attempts: 2 }
      )
      if (result?.copyQueued)
        runAfterResponse("generation", () => copyOutputs(id))
    } catch (caught) {
      if (!(caught instanceof FinalizeError)) throw caught
      // Higgsfield is unreachable right now: answer with what we know.
    }
    const fresh = await readGenerationStatuses(userId, [parsed.data.id])
    return fresh.items[0] ?? items[0]!
  })
}

function requireDatabase(): void {
  if (!isDatabaseConfigured()) {
    console.error("[generation] MongoDB is not configured")
    throw new UserError(LIBRARY_UNAVAILABLE)
  }
}
