import "server-only"

import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4 } from "@/lib/db/schemas"

/**
 * Server reads for the library pages. Scoped by the session user's id, so
 * another user's project reads exactly like a missing one (a 404).
 */
export async function getOwnedProject(
  id: string,
  userId: string
): Promise<{ id: string; name: string } | null> {
  if (!uuidV4.safeParse(id).success || !isDatabaseConfigured()) return null
  const { projects } = await getCollections()
  const doc = await projects.findOne(
    { _id: id, userId },
    { projection: { _id: 1, name: 1 } }
  )
  return doc ? { id: doc._id, name: doc.name } : null
}
