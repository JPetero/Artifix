import "server-only"

import { MODELS } from "@/generation/catalog"
import type { ModelEntry } from "@/generation/catalog/types"
import {
  fromPrice,
  ruleForWorkflow,
  type ModelPriceRules,
  type PricingRules,
} from "@/lib/billing/price"
import {
  buildPricingSeed,
  type ConsumerPrices,
  type PricingSnapshot,
} from "@/lib/billing/pricing-seed"
import { pricingConversion as conversionFor } from "@/lib/billing/pricing-policy"
import { invalidatePricingCache } from "@/lib/billing/pricing-table"
import { getCollections } from "@/lib/db/collections"
import {
  modelPricingSchema,
  type ModelPricingDocument,
  type PricingRule,
  type PricingRuleInput,
} from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"
import { UserError } from "@/lib/studio/action-result"

import consumer from "@/docs/research/higgsfield-consumer-prices.json" with { type: "json" }
import snapshot from "@/docs/research/console-2026-10-24/pricing-p1.json" with { type: "json" }

/**
 * Model toggles and price overrides for /admin/models (brief §7, §9;
 * decision 13.13). Every write marks the document as an owner override
 * (`overriddenAt`, `overriddenBy`), so `pnpm db:seed:pricing` leaves it
 * alone, and validates the whole document with the same `modelPricingSchema`
 * the pricing table reads with. "Reset to seed" rewrites the document from
 * the same snapshot the seed script uses and clears the override marker.
 * After each write the server's rules cache is dropped, so the next submit
 * and the next GET /api/pricing price with the new rules.
 */

export const ADMIN_PRICING_MESSAGES = {
  unknownModel: "That model is not in the catalog.",
  unknownWorkflow: "That workflow is not part of this model.",
  noPrice: "This model has no price yet. Set a price before enabling it.",
  freeWorkflow:
    "A workflow of this model would run for free. Price every workflow before enabling it.",
} as const

export function catalogEntry(modelId: string): ModelEntry {
  const entry = MODELS.find((item) => item.id === modelId)
  if (!entry) throw new UserError(ADMIN_PRICING_MESSAGES.unknownModel)
  return entry
}

/** The seed document for one model, from the console snapshot (and its consumer reference). */
export function seedDocFor(entry: ModelEntry) {
  const [doc] = buildPricingSeed(
    snapshot as PricingSnapshot,
    [entry],
    consumer as ConsumerPrices
  ).docs
  if (!doc) throw new Error(`No seed for ${entry.id}`)
  return doc
}

/** The conversion that travels with the rules (CREDIT_MARKUP, CREDIT_USD_VALUE, the policy). */
export function pricingConversion(): Omit<PricingRules, "models"> {
  const env = getEnv()
  return conversionFor({
    markup: env.CREDIT_MARKUP,
    creditUsd: env.CREDIT_USD_VALUE,
  })
}

export function priceRulesOf(doc: ModelPricingDocument): ModelPriceRules {
  return {
    enabled: doc.enabled,
    rule: doc.rule,
    ...(doc.workflows ? { workflows: doc.workflows } : {}),
    ...(doc.reference ? { reference: doc.reference } : {}),
  }
}

/**
 * The cheapest price of a model under one document (enabled or not); null
 * when it has none. $0 is the seed placeholder for an unpriced model, so it
 * counts as no price.
 */
export function fromPriceOf(
  entry: ModelEntry,
  doc: ModelPricingDocument
): { credits: number; usd: number } | null {
  const from = fromPrice(entry, {
    ...pricingConversion(),
    models: { [entry.id]: { ...priceRulesOf(doc), enabled: true } },
  })
  return from && from.usd > 0 ? from : null
}

/** Setting keys a rule may name: the entry's settings plus every workflow's own. */
export function settingKeysOf(entry: ModelEntry): string[] {
  const keys = new Set(Object.keys(entry.settings))
  for (const workflow of entry.workflows)
    for (const key of Object.keys(workflow.settings ?? {})) keys.add(key)
  return [...keys].sort()
}

/** Why a rule does not fit the model (unknown setting names), or null. */
export function ruleProblem(
  entry: ModelEntry,
  rule: PricingRuleInput
): string | null {
  const keys = new Set(settingKeysOf(entry))
  const named: string[] = []
  if (rule.type === "token_reserve") {
    named.push(rule.qualitySetting ?? "quality", rule.sizeSetting ?? "size")
    if (rule.countSetting) named.push(rule.countSetting)
  } else if (rule.type !== "flat")
    for (const rate of rule.rates) named.push(...Object.keys(rate.when ?? {}))
  if (rule.type === "per_second" || rule.type === "seedance_tokens")
    named.push(rule.durationSetting ?? "duration")
  if (rule.type === "per_image" && rule.countSetting)
    named.push(rule.countSetting)
  if (rule.type === "seedance_tokens")
    for (const pixels of rule.pixels ?? [])
      named.push(...Object.keys(pixels.when ?? {}))
  const unknown = named.find((key) => !keys.has(key))
  if (unknown === undefined) return null
  if (
    unknown === "duration" &&
    rule.type === "seedance_tokens" &&
    rule.outputFromSource
  )
    return null
  return `${entry.label} has no setting "${unknown}".`
}

/** Refuses a document that would sell a workflow for $0 (an unpriced fallback). */
function enableProblem(
  entry: ModelEntry,
  doc: ModelPricingDocument
): string | null {
  const rules = priceRulesOf(doc)
  for (const workflow of entry.workflows) {
    const rule = ruleForWorkflow(rules, workflow.id)
    if (rule.type === "flat" && rule.usd === 0)
      return ADMIN_PRICING_MESSAGES.freeWorkflow
  }
  if (!fromPriceOf(entry, doc)) return ADMIN_PRICING_MESSAGES.noPrice
  return null
}

async function currentDoc(
  entry: ModelEntry
): Promise<ModelPricingDocument | null> {
  const { modelPricing } = await getCollections()
  const raw = await modelPricing.findOne(
    { modelId: entry.id },
    { projection: { _id: 0 } }
  )
  if (!raw) return null
  const parsed = modelPricingSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

async function write(doc: ModelPricingDocument): Promise<void> {
  const valid = modelPricingSchema.parse(doc)
  const { modelPricing } = await getCollections()
  await modelPricing.replaceOne({ modelId: valid.modelId }, valid, {
    upsert: true,
  })
  invalidatePricingCache()
}

/** The stored document, or the seed when there is none (or it no longer parses). */
async function baseDoc(
  entry: ModelEntry,
  now: Date
): Promise<ModelPricingDocument> {
  const existing = await currentDoc(entry)
  if (existing) return existing
  return modelPricingSchema.parse({ ...seedDocFor(entry), updatedAt: now })
}

export async function setModelEnabled(
  modelId: string,
  enabled: boolean,
  adminId: string,
  now = new Date()
): Promise<ModelPricingDocument> {
  const entry = catalogEntry(modelId)
  const base = await baseDoc(entry, now)
  const doc: ModelPricingDocument = {
    ...base,
    enabled,
    overriddenAt: now,
    overriddenBy: adminId,
    updatedAt: now,
  }
  if (enabled) {
    const problem = enableProblem(entry, doc)
    if (problem) throw new UserError(problem)
  }
  await write(doc)
  return doc
}

/**
 * Replaces the default rule (`workflowId` null) or one workflow's rule.
 * The model keeps its enabled state; an enabled model must still price
 * every workflow above $0 afterwards.
 */
export async function overrideModelRule(
  modelId: string,
  workflowId: string | null,
  rule: PricingRule,
  adminId: string,
  now = new Date()
): Promise<ModelPricingDocument> {
  const entry = catalogEntry(modelId)
  if (
    workflowId !== null &&
    !entry.workflows.some((workflow) => workflow.id === workflowId)
  )
    throw new UserError(ADMIN_PRICING_MESSAGES.unknownWorkflow)
  const problem = ruleProblem(entry, rule)
  if (problem) throw new UserError(problem)
  const base = await baseDoc(entry, now)
  const doc: ModelPricingDocument = {
    ...base,
    ...(workflowId === null
      ? { rule }
      : { workflows: { ...base.workflows, [workflowId]: rule } }),
    source: `admin override ${now.toISOString().slice(0, 10)}`,
    overriddenAt: now,
    overriddenBy: adminId,
    updatedAt: now,
  }
  if (doc.enabled) {
    const blocked = enableProblem(entry, doc)
    if (blocked) throw new UserError(blocked)
  }
  await write(doc)
  return doc
}

/** Rewrites the model's document from the seed and clears the override marker. */
export async function resetModelPricing(
  modelId: string,
  now = new Date()
): Promise<ModelPricingDocument> {
  const entry = catalogEntry(modelId)
  const doc = modelPricingSchema.parse({
    ...seedDocFor(entry),
    updatedAt: now,
  })
  await write(doc)
  return doc
}
