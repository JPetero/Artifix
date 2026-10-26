import "server-only"

import { getCollections, type Collections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4, type LinkPageDocument } from "@/lib/db/schemas"

import type { AvatarOption, LinkPageRecord } from "./types"
import { isValidSlug, normalizeSlug } from "./validate"

/**
 * Server reads for link pages (decision 13.64). The owner's reads are
 * scoped by the session user's id, so another user's page reads exactly
 * like a missing one (a 404). The public read hides disabled pages.
 */

const AVATAR_GENERATIONS = 40
const AVATAR_OUTPUTS = 36
const AVATAR_UPLOADS = 24

export function toLinkPageRecord(doc: LinkPageDocument): LinkPageRecord {
  return {
    id: doc._id,
    slug: doc.slug,
    displayName: doc.displayName,
    bio: doc.bio,
    avatarUrl: doc.avatarUrl ?? null,
    buttons: doc.buttons.map((button) => ({
      label: button.label,
      url: button.url,
    })),
    adult: doc.adult,
    aiCharacter: doc.aiCharacter,
    disabled: doc.disabled === true,
    updatedAt: doc.updatedAt.getTime(),
  }
}

/** The user's pages, most recently edited first. */
export async function listOwnedLinkPages(
  userId: string
): Promise<LinkPageRecord[]> {
  if (!isDatabaseConfigured()) return []
  const { linkPages } = await getCollections()
  const docs = await linkPages
    .find({ userId })
    .sort({ updatedAt: -1 })
    .limit(100)
    .toArray()
  return docs.map(toLinkPageRecord)
}

/** One of the user's pages, or null (unknown, malformed or someone else's). */
export async function getOwnedLinkPage(
  id: string,
  userId: string
): Promise<LinkPageRecord | null> {
  if (!uuidV4.safeParse(id).success || !isDatabaseConfigured()) return null
  const { linkPages } = await getCollections()
  const doc = await linkPages.findOne({ _id: id, userId })
  return doc ? toLinkPageRecord(doc) : null
}

/** The public page for a slug, or null when it is unknown or disabled. */
export async function getPublicLinkPage(
  slug: string
): Promise<LinkPageRecord | null> {
  const value = normalizeSlug(slug)
  if (value !== slug || !isValidSlug(value) || !isDatabaseConfigured())
    return null
  const { linkPages } = await getCollections()
  const doc = await linkPages.findOne({
    slug: value,
    disabled: { $ne: true },
  })
  return doc ? toLinkPageRecord(doc) : null
}

function promptLabel(prompt: string): string {
  const text = prompt.replace(/\s+/g, " ").trim()
  if (!text) return "Generated image"
  return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text
}

/**
 * The pictures the avatar picker offers: the user's newest finished image
 * outputs (not deleted, stored copy still available) and image uploads.
 */
export async function listAvatarOptions(
  userId: string
): Promise<AvatarOption[]> {
  if (!isDatabaseConfigured()) return []
  const { generations, uploads } = await getCollections()
  const [runs, files] = await Promise.all([
    generations
      .find(
        {
          userId,
          deletedAt: { $exists: false },
          status: "completed",
          "outputs.kind": "image",
        },
        { projection: { outputs: 1, prompt: 1 } }
      )
      .sort({ createdAt: -1, _id: -1 })
      .limit(AVATAR_GENERATIONS)
      .toArray(),
    uploads
      .find(
        { userId, status: "complete", kind: "image" },
        { projection: { publicUrl: 1, name: 1 } }
      )
      .sort({ createdAt: -1 })
      .limit(AVATAR_UPLOADS)
      .toArray(),
  ])
  const options: AvatarOption[] = []
  const seen = new Set<string>()
  for (const run of runs) {
    for (const output of run.outputs) {
      if (options.length >= AVATAR_OUTPUTS) break
      if (output.kind !== "image" || output.unavailable) continue
      if (seen.has(output.url)) continue
      seen.add(output.url)
      options.push({
        url: output.url,
        source: "generation",
        label: promptLabel(run.prompt),
      })
    }
  }
  for (const file of files) {
    if (seen.has(file.publicUrl)) continue
    seen.add(file.publicUrl)
    options.push({
      url: file.publicUrl,
      source: "upload",
      label: file.name?.trim() || "Uploaded image",
    })
  }
  return options
}

/**
 * True when `url` is one of the user's own images: an image output of a
 * finished, not deleted generation, or a complete image upload.
 */
export async function isOwnedImage(
  collections: Pick<Collections, "generations" | "uploads">,
  userId: string,
  url: string
): Promise<boolean> {
  const output = await collections.generations.countDocuments(
    {
      userId,
      deletedAt: { $exists: false },
      status: "completed",
      outputs: {
        $elemMatch: { url, kind: "image", unavailable: { $exists: false } },
      },
    },
    { limit: 1 }
  )
  if (output > 0) return true
  const upload = await collections.uploads.countDocuments(
    { userId, status: "complete", kind: "image", publicUrl: url },
    { limit: 1 }
  )
  return upload > 0
}
