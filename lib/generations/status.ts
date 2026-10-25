import "server-only"

import { getCollections } from "@/lib/db/collections"
import type { GenerationDocument } from "@/lib/db/schemas"
import { runPhase } from "@/lib/studio/history"
import type {
  GenerationStatusItem,
  GenerationStatusResponse,
} from "@/lib/studio/generation-status"

/**
 * The browser's status poll (brief §7 Client status, decision 13.5): reads
 * MongoDB only, never Higgsfield, and only the caller's own, undeleted
 * generations. Another user's id reads exactly like a missing one.
 */
export async function readGenerationStatuses(
  userId: string,
  ids: readonly string[]
): Promise<GenerationStatusResponse> {
  const { generations } = await getCollections()
  const docs = await generations
    .find(
      { _id: { $in: [...ids] }, userId, deletedAt: { $exists: false } },
      { projection: { status: 1, outputs: 1, error: 1, hfCompletedAt: 1 } }
    )
    .toArray()
  const found = new Map(docs.map((doc) => [doc._id, doc]))
  return {
    items: ids.flatMap((id) => {
      const doc = found.get(id)
      return doc ? [toStatusItem(doc)] : []
    }),
    notFound: ids.filter((id) => !found.has(id)),
  }
}

export function toStatusItem(
  doc: Pick<GenerationDocument, "_id" | "status" | "outputs" | "error"> &
    Partial<Pick<GenerationDocument, "hfCompletedAt">>
): GenerationStatusItem {
  const phase = runPhase(doc)
  return {
    id: doc._id,
    status: doc.status,
    // Outputs whose copy was given up point at expired platform URLs.
    outputs:
      doc.status === "completed"
        ? doc.outputs
            .filter((output) => !output.unavailable)
            .map((output) => ({
              kind: output.kind,
              url: output.url,
              ...(output.width ? { width: output.width } : {}),
              ...(output.height ? { height: output.height } : {}),
              ...(output.durationSec
                ? { durationSec: output.durationSec }
                : {}),
            }))
        : [],
    error: doc.error ?? null,
    ...(phase ? { phase } : {}),
  }
}
