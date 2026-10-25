"use client"

import type { MediaItem, ModelEntry } from "@/generation/catalog"
import {
  useGenerationPrice,
  useModelPriceFrom as usePriceFrom,
  useUnpricedModelIds,
  type GenerationPriceState,
} from "@/lib/billing/use-pricing"

/**
 * The generator's prices (brief §7: the UI shows the same price
 * `submitGeneration` charges), over the billing hooks of decision 13.28:
 * the rules come from GET /api/pricing and the same pure `priceFor` the
 * server runs turns them into credits. Nothing shows a made-up price: while
 * the rules load the number is hidden.
 */

export type { GenerationPriceState }

/**
 * The current panel's price: "loading", "ready" (credits, or waived for
 * admins) or "unavailable" (no price: Generate is disabled).
 */
export function useGenerationCost(
  entry: ModelEntry,
  settings: Readonly<Record<string, unknown>>,
  media: readonly MediaItem[],
  options: { inputMode?: string; isAdmin?: boolean; textLength?: number } = {}
): GenerationPriceState {
  return useGenerationPrice(entry, settings, media, options)
}

/** The picker's "from ✦N" for a model, or null when unknown. */
export function useModelPriceFrom(modelId: string): number | null {
  return usePriceFrom(modelId)?.credits ?? null
}

/** Models without a price, hidden from the picker; null while the rules load. */
export { useUnpricedModelIds }
