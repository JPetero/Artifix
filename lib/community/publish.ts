import "server-only"

import { REPORT_REASONS, uuidV4 } from "@/lib/db/schemas"
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit"
import { UserError } from "@/lib/studio/action-result"
import { libraryCollections } from "@/lib/studio/server-db"
import { z } from "zod"

import { COMMUNITY_MESSAGES, publishBlocker } from "./rules"

/**
 * The community writes, shared by lib/community/actions.ts (one generation)
 * and lib/library/actions.ts (bulk publish). Callers resolve the user id
 * from the session first; every query here is scoped by it, so another
 * user's generation answers exactly like one that does not exist (brief
 * §5, §10). Errors a user should read are UserErrors.
 */

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE

/** Per-user limits on community writes, keyed by user id (brief §10). */
export const COMMUNITY_RATE_LIMITS = {
  /** Publish and unpublish calls (a bulk publish counts once). */
  publish: { scope: "community:publish", limit: 30, windowMs: MINUTE },
  /** Reports, per hour. */
  report: { scope: "community:report", limit: 20, windowMs: HOUR },
} as const satisfies Record<string, RateLimitRule>

export async function limitCommunity(
  rule: RateLimitRule,
  userId: string,
  message: string
): Promise<void> {
  const result = await consumeRateLimit(rule, userId)
  if (!result.allowed) throw new UserError(message)
}

/**
 * Publishes one of the user's generations. Idempotent: an item that is
 * already public keeps its original `publishedAt`.
 */
export async function publishOwned(
  userId: string,
  generationId: string,
  now = new Date()
): Promise<void> {
  const { generations } = await libraryCollections()
  const doc = await generations.findOne(
    { _id: generationId, userId, deletedAt: { $exists: false } },
    {
      projection: {
        status: 1,
        surface: 1,
        outputs: 1,
        copyPending: 1,
        deletedAt: 1,
        isPublic: 1,
        modelId: 1,
        settings: 1,
      },
    }
  )
  if (!doc) throw new UserError(COMMUNITY_MESSAGES.notFound)
  const blocker = publishBlocker(doc)
  if (blocker) throw new UserError(blocker)
  if (doc.isPublic) return
  // The same conditions again, atomically: a delete or a status change
  // between the read and this write leaves the generation private.
  const result = await generations.updateOne(
    {
      _id: generationId,
      userId,
      deletedAt: { $exists: false },
      status: "completed",
      copyPending: { $exists: false },
      surface: { $in: ["image", "video"] },
    },
    { $set: { isPublic: true, publishedAt: now, updatedAt: now } }
  )
  if (result.matchedCount === 0)
    throw new UserError(COMMUNITY_MESSAGES.notFound)
}

/** Takes one of the user's generations off Community. Idempotent. */
export async function unpublishOwned(
  userId: string,
  generationId: string,
  now = new Date()
): Promise<void> {
  const { generations } = await libraryCollections()
  const result = await generations.updateOne(
    { _id: generationId, userId, deletedAt: { $exists: false } },
    { $set: { isPublic: false, updatedAt: now }, $unset: { publishedAt: "" } }
  )
  if (result.matchedCount === 0)
    throw new UserError(COMMUNITY_MESSAGES.notFound)
}

export const reportInputSchema = z.object({
  id: uuidV4,
  reason: z.enum(REPORT_REASONS),
  note: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((value) => value || undefined),
})

/**
 * Files (or updates) the user's report on a published generation. Only
 * public items can be reported; an unpublished, deleted or unknown id
 * answers "not found". One open report per reporter and generation.
 */
export async function reportPublished(
  reporterId: string,
  input: z.output<typeof reportInputSchema>,
  now = new Date()
): Promise<void> {
  const { generations, reports } = await libraryCollections()
  const doc = await generations.findOne(
    {
      _id: input.id,
      isPublic: true,
      status: "completed",
      deletedAt: { $exists: false },
    },
    { projection: { userId: 1 } }
  )
  if (!doc) throw new UserError(COMMUNITY_MESSAGES.notFound)
  if (doc.userId === reporterId)
    throw new UserError(COMMUNITY_MESSAGES.ownReport)
  await reports.updateOne(
    {
      generationId: input.id,
      reporterId,
      resolvedAt: { $exists: false },
    },
    {
      $set: {
        reason: input.reason,
        ownerId: doc.userId,
        updatedAt: now,
        ...(input.note ? { note: input.note } : {}),
      },
      ...(input.note ? {} : { $unset: { note: "" } }),
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  )
}

/**
 * For the admin moderation queue (brief §9 /admin, §10 "admin unpublish"):
 * takes any generation off Community and closes its open reports. The
 * caller must have checked that the session user is an admin.
 */
export async function adminUnpublish(
  generationId: string,
  adminId: string,
  now = new Date()
): Promise<boolean> {
  const { generations } = await libraryCollections()
  const result = await generations.updateOne(
    { _id: generationId },
    { $set: { isPublic: false, updatedAt: now }, $unset: { publishedAt: "" } }
  )
  if (result.matchedCount === 0) return false
  await resolveReports(generationId, adminId, "unpublished", now)
  return true
}

/** Closes every open report on a generation ("dismissed" keeps it public). */
export async function resolveReports(
  generationId: string,
  adminId: string,
  resolution: "unpublished" | "dismissed",
  now = new Date()
): Promise<number> {
  const { reports } = await libraryCollections()
  const result = await reports.updateMany(
    { generationId, resolvedAt: { $exists: false } },
    {
      $set: {
        resolvedAt: now,
        resolution,
        resolvedBy: adminId,
        updatedAt: now,
      },
    }
  )
  return result.modifiedCount
}
