"use server"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { isOwnedImage } from "@/lib/link-pages/read"
import {
  mediaUrlSchema,
  uuidV4,
  type CastMemberDocument,
} from "@/lib/db/schemas"
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { libraryCollections, runAction } from "@/lib/studio/server-db"

import {
  isCastKind,
  MAX_MEMBERS_PER_USER,
  memberImageUrls,
  validateCastMember,
  validateName,
  type CastMember,
} from "./model"
import { toCastMember } from "./read"

/**
 * Cast library server actions (decision 13.78). Every action resolves the
 * session user itself and scopes each query by `userId`: another user's
 * member answers "not found", never "forbidden" (brief §5, §10). Every image
 * a member holds must be one of the user's own completed image outputs or
 * uploads; images already saved on the member are not re-checked.
 */

const SIGN_IN = "Sign in to manage your Cast."
const NOT_FOUND = "Not found in your Cast."
const LABEL = "cast"

const HOUR = 60 * 60 * 1000

const CAST_RATE_LIMITS = {
  create: { scope: "cast:create", limit: 60, windowMs: HOUR },
  write: { scope: "cast:write", limit: 60, windowMs: 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>

/** Creates an empty member of a kind; the editor fills in the rest. */
export async function createCastMember(
  data: { kind: string; name: string } | unknown
): Promise<ActionResult<{ id: string }>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const record = isRecord(data) ? data : {}
    if (!isCastKind(record.kind)) throw new UserError("Pick a kind.")
    const name = validateName(record.name)
    if (!name.ok) throw new UserError(name.error)
    await limit(
      CAST_RATE_LIMITS.create,
      userId,
      "You added a lot in a short time. Try again in an hour."
    )
    const { castMembers } = await libraryCollections()
    const count = await castMembers.countDocuments(
      { userId },
      { limit: MAX_MEMBERS_PER_USER }
    )
    if (count >= MAX_MEMBERS_PER_USER)
      throw new UserError(
        `Your Cast holds up to ${MAX_MEMBERS_PER_USER} entries. Delete one first.`
      )
    const now = new Date()
    const doc: CastMemberDocument = {
      _id: crypto.randomUUID(),
      userId,
      kind: record.kind,
      name: name.value,
      description: "",
      traits: {},
      images: [],
      looks: [],
      createdAt: now,
      updatedAt: now,
    }
    await castMembers.insertOne(doc)
    return { id: doc._id }
  })
}

/**
 * Saves the whole member. Its kind never changes; every image not already
 * on it must be the user's own, and a look's outfit must be one of the
 * user's outfits (else it is dropped).
 */
export async function updateCastMember(
  data: { id: string } | unknown
): Promise<ActionResult<CastMember>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const record = isRecord(data) ? data : {}
    const id = uuidV4.safeParse(record.id)
    if (!id.success) throw new UserError(NOT_FOUND)
    await limit(
      CAST_RATE_LIMITS.write,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const collections = await libraryCollections()
    const current = await collections.castMembers.findOne({
      _id: id.data,
      userId,
    })
    if (!current) throw new UserError(NOT_FOUND)
    const check = validateCastMember({ ...record, kind: current.kind })
    if (!check.ok) throw new UserError(check.error)
    const member = check.value

    const known = new Set(memberImageUrls(toCastMember(current)))
    for (const url of new Set(memberImageUrls(member))) {
      if (known.has(url)) continue
      const owned =
        mediaUrlSchema.safeParse(url).success &&
        (await isOwnedImage(collections, userId, url))
      if (!owned)
        throw new UserError("Use pictures from your own images or uploads.")
    }

    const outfitIds = [
      ...new Set(member.looks.flatMap((look) => look.outfitId ?? [])),
    ]
    const outfits = outfitIds.length
      ? new Set(
          (
            await collections.castMembers
              .find(
                { _id: { $in: outfitIds }, userId, kind: "outfit" },
                { projection: { _id: 1 } }
              )
              .toArray()
          ).map((doc) => doc._id)
        )
      : new Set<string>()
    const looks = member.looks.map((look) => ({
      ...look,
      outfitId:
        look.outfitId && outfits.has(look.outfitId) ? look.outfitId : null,
    }))

    const updated = await collections.castMembers.findOneAndUpdate(
      { _id: id.data, userId },
      {
        $set: {
          name: member.name,
          description: member.description,
          traits: member.traits,
          images: member.images,
          looks,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" }
    )
    if (!updated) throw new UserError(NOT_FOUND)
    return toCastMember(updated)
  })
}

/** Deletes one member; looks that used it as their outfit forget it. */
export async function deleteCastMember(
  data: { id: string } | unknown
): Promise<ActionResult<null>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const id = uuidV4.safeParse(isRecord(data) ? data.id : undefined)
    if (!id.success) throw new UserError(NOT_FOUND)
    await limit(
      CAST_RATE_LIMITS.write,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const { castMembers } = await libraryCollections()
    const result = await castMembers.deleteOne({ _id: id.data, userId })
    if (result.deletedCount === 0) throw new UserError(NOT_FOUND)
    await castMembers.updateMany(
      { userId, "looks.outfitId": id.data },
      { $set: { "looks.$[look].outfitId": null } },
      { arrayFilters: [{ "look.outfitId": id.data }] }
    )
    return null
  })
}

// helpers -------------------------------------------------------------------

async function signedIn(): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(SIGN_IN)
  return userId
}

async function limit(
  rule: RateLimitRule,
  userId: string,
  message: string
): Promise<void> {
  const result = await consumeRateLimit(rule, userId)
  if (!result.allowed) throw new UserError(message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
