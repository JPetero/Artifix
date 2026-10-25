import "server-only"

import { isDeepStrictEqual } from "node:util"

import type { Collection } from "mongodb"

import { modelPricingSchema, type ModelPricingDocument } from "@/lib/db/schemas"

import type { SeedDoc } from "./pricing-seed"
import { invalidatePricingCache } from "./pricing-table"

/**
 * Writes the pricing seed into `model_pricing` (scripts/seed-pricing.ts).
 * Idempotent: an unchanged document is left alone, and a document the owner
 * overrode in /admin (`overriddenAt`) is never overwritten.
 */

export type SeedResult = {
  inserted: string[]
  updated: string[]
  unchanged: string[]
  /** Owner overrides the seed left alone. */
  overridden: string[]
}

type Comparable = Omit<ModelPricingDocument, "updatedAt">

function comparable(doc: Partial<ModelPricingDocument>): Partial<Comparable> {
  const { updatedAt, ...rest } = doc
  void updatedAt
  return rest
}

export async function applyPricingSeed(
  collection: Collection<ModelPricingDocument>,
  docs: readonly SeedDoc[],
  now: Date = new Date()
): Promise<SeedResult> {
  const result: SeedResult = {
    inserted: [],
    updated: [],
    unchanged: [],
    overridden: [],
  }
  for (const seed of docs) {
    const doc = modelPricingSchema.parse({ ...seed, updatedAt: now })
    const existing = await collection.findOne(
      { modelId: doc.modelId },
      { projection: { _id: 0 } }
    )
    if (existing?.overriddenAt) {
      // The consumer reference is market data, not part of the owner's
      // override: it follows the seed even on an overridden document.
      if (!isDeepStrictEqual(existing.reference, doc.reference))
        await collection.updateOne(
          { modelId: doc.modelId },
          doc.reference
            ? { $set: { reference: doc.reference } }
            : { $unset: { reference: "" } }
        )
      result.overridden.push(doc.modelId)
      continue
    }
    if (existing && isDeepStrictEqual(comparable(existing), comparable(doc))) {
      result.unchanged.push(doc.modelId)
      continue
    }
    await collection.updateOne(
      { modelId: doc.modelId, overriddenAt: { $exists: false } },
      { $set: doc },
      { upsert: !existing }
    )
    ;(existing ? result.updated : result.inserted).push(doc.modelId)
  }
  invalidatePricingCache()
  return result
}
