import "server-only"

import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4, type CastMemberDocument } from "@/lib/db/schemas"

import type { CastMember } from "./model"

/**
 * Server reads for the Cast library (decision 13.75). Every read is scoped
 * by the session user's id, so another user's member reads exactly like a
 * missing one (a 404).
 */

export function toCastMember(doc: CastMemberDocument): CastMember {
  return {
    id: doc._id,
    kind: doc.kind,
    name: doc.name,
    description: doc.description,
    traits: { ...doc.traits },
    images: doc.images.map((image) => ({ url: image.url, label: image.label })),
    looks: doc.looks.map((look) => ({
      id: look.id,
      name: look.name,
      outfit: look.outfit,
      outfitId: look.outfitId,
      images: look.images.map((image) => ({
        url: image.url,
        label: image.label,
      })),
    })),
    updatedAt: doc.updatedAt.getTime(),
  }
}

/** The user's whole Cast, most recently edited first. */
export async function listOwnedCast(userId: string): Promise<CastMember[]> {
  if (!isDatabaseConfigured()) return []
  const { castMembers } = await getCollections()
  const docs = await castMembers
    .find({ userId })
    .sort({ updatedAt: -1 })
    .limit(500)
    .toArray()
  return docs.map(toCastMember)
}

/** One of the user's members, or null (unknown, malformed or someone else's). */
export async function getOwnedCastMember(
  id: string,
  userId: string
): Promise<CastMember | null> {
  if (!uuidV4.safeParse(id).success || !isDatabaseConfigured()) return null
  const { castMembers } = await getCollections()
  const doc = await castMembers.findOne({ _id: id, userId })
  return doc ? toCastMember(doc) : null
}
