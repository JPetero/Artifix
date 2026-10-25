import "server-only"

import { MODELS } from "@/generation/catalog"
import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { modelPricingSchema } from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"
import { isModelHidden } from "@/lib/providers/config"

import type { ModelPriceRules, PricingRules } from "./price"
import { pricingConversion } from "./pricing-policy"

/**
 * The pricing rules, read from `model_pricing` (decision 13.13): seeded by
 * `pnpm db:seed:pricing`, overridable per model by the owner (/admin). Read
 * on the server, cached for a minute, and served to the browser by
 * GET /api/pricing so the Generate button prices exactly like the server.
 * The markup and the value of a credit come from the env (CREDIT_MARKUP,
 * CREDIT_USD_VALUE) and travel with the rules, with the 30%-under target
 * and the no-loss floor (lib/billing/pricing-policy.ts, decision 13.31).
 */

const CACHE_MS = 60_000

let cached: { at: number; rules: PricingRules } | undefined
let inflight: Promise<PricingRules> | undefined
let warnedEmpty = false

/** Drops the cache (after an override or a seed, and in tests). */
export function invalidatePricingCache(): void {
  cached = undefined
  inflight = undefined
}

function conversion(): Omit<PricingRules, "models"> {
  const env = getEnv()
  return pricingConversion({
    markup: env.CREDIT_MARKUP,
    creditUsd: env.CREDIT_USD_VALUE,
  })
}

async function load(): Promise<PricingRules> {
  const models: Record<string, ModelPriceRules> = {}
  // A direct provider without its API key is off (decision 13.33): its
  // models leave the table, so the picker hides them and submits refuse.
  const hidden = new Set(
    MODELS.filter((entry) => isModelHidden(entry)).map((entry) => entry.id)
  )
  if (isDatabaseConfigured()) {
    const { modelPricing } = await getCollections()
    const docs = await modelPricing
      .find({}, { projection: { _id: 0 } })
      .toArray()
    for (const raw of docs) {
      // A malformed override hides its model instead of mispricing it.
      const parsed = modelPricingSchema.safeParse(raw)
      if (!parsed.success) {
        console.error("[billing][alert] invalid model_pricing document", {
          modelId: typeof raw.modelId === "string" ? raw.modelId : "unknown",
        })
        continue
      }
      const doc = parsed.data
      if (hidden.has(doc.modelId)) continue
      models[doc.modelId] = {
        enabled: doc.enabled,
        rule: doc.rule,
        ...(doc.workflows ? { workflows: doc.workflows } : {}),
        ...(doc.reference ? { reference: doc.reference } : {}),
      }
    }
    if (docs.length === 0 && !warnedEmpty) {
      warnedEmpty = true
      console.warn(
        "[billing] model_pricing is empty, so every model is unavailable. Run `pnpm db:seed:pricing`."
      )
    }
  }
  return { ...conversion(), models }
}

/** The current rules (cached for a minute; concurrent callers share one read). */
export async function getPricingTable(): Promise<PricingRules> {
  const now = Date.now()
  if (cached && now - cached.at < CACHE_MS) return cached.rules
  inflight ??= load()
    .then((rules) => {
      cached = { at: Date.now(), rules }
      return rules
    })
    .finally(() => {
      inflight = undefined
    })
  return inflight
}
