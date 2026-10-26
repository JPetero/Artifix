"use server"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { mediaUrlSchema, uuidV4, type LinkPageDocument } from "@/lib/db/schemas"
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import {
  isDuplicateKeyError,
  libraryCollections,
  runAction,
} from "@/lib/studio/server-db"

import { isOwnedImage, toLinkPageRecord } from "./read"
import type { LinkPageResult, LinkPagesResult } from "./types"
import {
  MAX_PAGES_PER_USER,
  validateDisplayName,
  validateLinkPage,
  validateSlugInput,
} from "./validate"

/**
 * Link page server actions (decision 13.64). Every action resolves the
 * session user itself and scopes each query by `userId`: another user's
 * page answers "not found", never "forbidden" (brief §5, §10). Inputs are
 * checked by the pure rules in ./validate.ts; an avatar must be one of the
 * user's own images. Staff disable pages through lib/admin/actions.ts.
 */

const SIGN_IN = "Sign in to manage your link pages."
const NOT_FOUND = "Link page not found."
const SLUG_TAKEN = "That address is taken. Pick another."
const LABEL = "link-pages"

const HOUR = 60 * 60 * 1000

/** New pages per user and hour; edits and deletes per user and minute. */
const LINK_PAGE_RATE_LIMITS = {
  create: { scope: "link-pages:create", limit: 10, windowMs: HOUR },
  write: { scope: "link-pages:write", limit: 60, windowMs: 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>

/** The user's link pages, most recently edited first. */
export async function listLinkPages(): Promise<LinkPagesResult> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const { linkPages } = await libraryCollections()
    const docs = await linkPages
      .find({ userId })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray()
    return docs.map(toLinkPageRecord)
  })
}

/**
 * Creates a page from an address and a name. It starts with no buttons,
 * the 18+ gate on and the AI label on; the editor fills in the rest.
 */
export async function createLinkPage(
  data: { slug: string; displayName: string } | unknown
): Promise<ActionResult<{ id: string; slug: string }>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const record = isRecord(data) ? data : {}
    const slug = validateSlugInput(record.slug)
    if (!slug.ok) throw new UserError(slug.error)
    const name = validateDisplayName(record.displayName)
    if (!name.ok) throw new UserError(name.error)
    await limit(
      LINK_PAGE_RATE_LIMITS.create,
      userId,
      "You made several pages in a short time. Try again in an hour."
    )
    const { linkPages } = await libraryCollections()
    const count = await linkPages.countDocuments(
      { userId },
      { limit: MAX_PAGES_PER_USER }
    )
    if (count >= MAX_PAGES_PER_USER)
      throw new UserError(
        `You can keep up to ${MAX_PAGES_PER_USER} link pages. Delete one first.`
      )
    const now = new Date()
    const doc: LinkPageDocument = {
      _id: crypto.randomUUID(),
      userId,
      slug: slug.slug,
      displayName: name.displayName,
      bio: "",
      buttons: [],
      adult: true,
      aiCharacter: true,
      createdAt: now,
      updatedAt: now,
    }
    try {
      await linkPages.insertOne(doc)
    } catch (caught) {
      if (isDuplicateKeyError(caught)) throw new UserError(SLUG_TAKEN)
      throw caught
    }
    return { id: doc._id, slug: doc.slug }
  })
}

/**
 * Saves the whole page. The address may change (it must still be free);
 * a new avatar must be one of the user's own images. A page staff
 * disabled can still be edited, and stays disabled.
 */
export async function updateLinkPage(
  data: { id: string } | unknown
): Promise<LinkPageResult> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const record = isRecord(data) ? data : {}
    const id = uuidV4.safeParse(record.id)
    if (!id.success) throw new UserError(NOT_FOUND)
    const check = validateLinkPage(record)
    if (!check.ok) throw new UserError(check.error)
    const page = check.value
    await limit(
      LINK_PAGE_RATE_LIMITS.write,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const collections = await libraryCollections()
    const current = await collections.linkPages.findOne({
      _id: id.data,
      userId,
    })
    if (!current) throw new UserError(NOT_FOUND)
    if (page.avatarUrl !== null && page.avatarUrl !== current.avatarUrl) {
      const owned =
        mediaUrlSchema.safeParse(page.avatarUrl).success &&
        (await isOwnedImage(collections, userId, page.avatarUrl))
      if (!owned)
        throw new UserError("Choose a picture from your own images or uploads.")
    }
    const now = new Date()
    const { avatarUrl, ...fields } = page
    try {
      const updated = await collections.linkPages.findOneAndUpdate(
        { _id: id.data, userId },
        avatarUrl === null
          ? { $set: { ...fields, updatedAt: now }, $unset: { avatarUrl: "" } }
          : { $set: { ...fields, avatarUrl, updatedAt: now } },
        { returnDocument: "after" }
      )
      if (!updated) throw new UserError(NOT_FOUND)
      return toLinkPageRecord(updated)
    } catch (caught) {
      if (isDuplicateKeyError(caught)) throw new UserError(SLUG_TAKEN)
      throw caught
    }
  })
}

/** Deletes one of the user's pages; its address becomes free again. */
export async function deleteLinkPage(
  data: { id: string } | unknown
): Promise<ActionResult<null>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const id = uuidV4.safeParse(isRecord(data) ? data.id : undefined)
    if (!id.success) throw new UserError(NOT_FOUND)
    await limit(
      LINK_PAGE_RATE_LIMITS.write,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const { linkPages } = await libraryCollections()
    const result = await linkPages.deleteOne({ _id: id.data, userId })
    if (result.deletedCount === 0) throw new UserError(NOT_FOUND)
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
