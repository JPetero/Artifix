"use server"

import { z } from "zod"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { uuidV4 } from "@/lib/db/schemas"
import { UserError } from "@/lib/studio/action-result"
import { runAction } from "@/lib/studio/server-db"

import {
  COMMUNITY_RATE_LIMITS,
  limitCommunity,
  publishOwned,
  reportInputSchema,
  reportPublished,
  unpublishOwned,
} from "./publish"
import { listCommunityFeed } from "./read"
import { COMMUNITY_MESSAGES } from "./rules"
import type { CommunityPageResult, CommunityResult } from "./types"

/**
 * Community server actions (brief §9, §10, decision 6.14). Each one resolves
 * the session user itself, validates its input with zod, and scopes every
 * query by that user: another user's id answers "Generation not found.",
 * never "forbidden". Publish/unpublish and report are rate limited per user.
 * Results are values, never throws (lib/studio/action-result.ts).
 */

const idInput = z.object({ id: uuidV4 })
const pageInput = z.object({
  cursor: z.string().max(64).nullish(),
  kind: z.enum(["all", "image", "video"]).optional(),
})

/** Publishes one of the signed-in user's finished generations. */
export async function publishGeneration(
  data: { id: string } | unknown
): Promise<CommunityResult> {
  return settle("community", async () => {
    const { id } = parse(idInput, data)
    const userId = await signedIn(COMMUNITY_MESSAGES.signInPublish)
    await limitCommunity(
      COMMUNITY_RATE_LIMITS.publish,
      userId,
      COMMUNITY_MESSAGES.publishLimit
    )
    await publishOwned(userId, id)
  })
}

/** Takes one of the signed-in user's generations off Community. */
export async function unpublishGeneration(
  data: { id: string } | unknown
): Promise<CommunityResult> {
  return settle("community", async () => {
    const { id } = parse(idInput, data)
    const userId = await signedIn(COMMUNITY_MESSAGES.signInPublish)
    await limitCommunity(
      COMMUNITY_RATE_LIMITS.publish,
      userId,
      COMMUNITY_MESSAGES.publishLimit
    )
    await unpublishOwned(userId, id)
  })
}

/** Reports a published generation for moderation (stored in `reports`). */
export async function reportGeneration(
  data: { id: string; reason: string; note?: string } | unknown
): Promise<CommunityResult> {
  return settle("community", async () => {
    const input = parse(reportInputSchema, data)
    const userId = await signedIn(COMMUNITY_MESSAGES.signInReport)
    await limitCommunity(
      COMMUNITY_RATE_LIMITS.report,
      userId,
      COMMUNITY_MESSAGES.reportLimit
    )
    await reportPublished(userId, input)
  })
}

/** The next page of the public feed; signed-out visitors can browse it. */
export async function loadCommunityPage(
  data: { cursor?: string | null; kind?: string } | unknown
): Promise<CommunityPageResult> {
  return runAction("community", async () => {
    const { cursor, kind } = parse(pageInput, data ?? {})
    return listCommunityFeed({ cursor, kind })
  })
}

async function signedIn(message: string): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(message)
  return userId
}

async function settle(
  label: string,
  body: () => Promise<void>
): Promise<CommunityResult> {
  const result = await runAction(label, body)
  return result.ok ? { ok: true } : { ok: false, error: result.error }
}

/** Validates action input; the message names the field, never echoes it. */
function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data)
  if (!result.success) {
    const field = result.error.issues[0]?.path.join(".")
    throw new UserError(
      field ? `Invalid ${field}.` : "Invalid request. Reload and try again."
    )
  }
  return result.data
}
