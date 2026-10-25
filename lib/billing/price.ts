import { MODELS } from "@/generation/catalog"
import { findWorkflow } from "@/generation/catalog/mappers"
import {
  dependencyMet,
  effectiveSettings,
  parseWorkflowSettings,
} from "@/generation/catalog/parse-settings"
import { shotsDuration, shotsOf } from "@/generation/catalog/structured"
import type {
  CatalogEntry,
  GenerationPlane,
  MediaKind,
  MediaRole,
  ModelEntry,
  SettingValue,
  Workflow,
} from "@/generation/catalog/types"
import type {
  PriceReferenceInput,
  PricingRuleInput,
  TokenUsage,
} from "@/lib/db/schemas"

/**
 * The price function (brief §7, decisions 13.13 and 13.31): pure and
 * client-safe, so the Generate button, the picker's "from" prices and
 * `submitGeneration` all compute the same number.
 *
 *   target  = ceil(targetShare × higgsfieldConsumerUsd / creditUsd)
 *             (no consumer reference: ceil(apiUsd × markup / creditUsd))
 *   floor   = ceil(apiUsd × floorCreditsPerUsd)
 *   credits = max(target, floor)
 *
 * `apiUsd` comes from the model's `model_pricing` rule for the workflow
 * (REST path) the request routes to; the consumer price from its
 * `reference` (lib/billing/pricing-policy.ts explains the policy). Nothing
 * here reads the environment: the markup, the value of a credit, the target
 * share and the floor travel with the rules (`PricingRules`, built on the
 * server by lib/billing/pricing-table.ts).
 */

/** One attached media item, as far as pricing cares. */
export type PriceMedia = {
  role: MediaRole
  kind?: MediaKind
  /** Videos: the length in seconds, when known. */
  durationSec?: number
}

/** A model's rules, as `model_pricing` stores them (client-safe subset). */
export type ModelPriceRules = {
  enabled: boolean
  rule: PricingRuleInput
  /** Per catalog workflow id; a workflow without one uses `rule`. */
  workflows?: Readonly<Record<string, PricingRuleInput>>
  /** Higgsfield's consumer price (decision 13.31); absent: no reference. */
  reference?: PriceReferenceInput
}

/** Everything priceFor needs: the rules plus the credit conversion. */
export type PricingRules = {
  /**
   * CREDIT_MARKUP: multiplier on Higgsfield's API cost, used only where no
   * consumer reference exists (the floor still applies).
   */
  markup: number
  /** CREDIT_USD_VALUE: list USD value of one credit. */
  creditUsd: number
  /** Our price as a share of Higgsfield's consumer price (0.7: 30% under). */
  targetShare: number
  /**
   * The no-loss floor in credits per API USD: (1 + minMargin) / the worst
   * net USD a credit brings in (lib/billing/pricing-policy.ts). 0: no floor
   * (only tests of the bare markup pass that).
   */
  floorCreditsPerUsd: number
  models: Readonly<Record<string, ModelPriceRules>>
}

/** Which term set the price (decision 13.31). */
export type PricedBy = "target" | "floor" | "markup"

export type PriceQuote = {
  /** What the run costs, in credits (a whole number ≥ 0). */
  credits: number
  /** Higgsfield's API cost in USD the credits were computed from. */
  usd: number
  /** Higgsfield's consumer price for this configuration, when referenced. */
  hfUsd?: number
  /** The 30%-under target (or the markup price without a reference). */
  targetCredits: number
  /** The no-loss floor. */
  floorCredits: number
  /** Which one is the price: credits = max(targetCredits, floorCredits). */
  pricedBy: PricedBy
  /** How the USD was computed, e.g. "5 s × $0.042/s". */
  basis: string
  /** The catalog workflow the request routes to. */
  workflowId: string
  /**
   * Videos whose length the rule needed but which had none: each was
   * priced at the rule's shortest accepted source. The server never charges
   * such a quote; the browser shows it as a "from" price until it knows.
   */
  missingDurations: number
  /**
   * A token reserve (decision 13.36): `credits` is the most the run can
   * cost ("up to N"); the unused part is refunded once the provider reports
   * its usage. `tokens` is the reserve's token breakdown.
   */
  upTo?: true
  tokens?: TokenUsage
}

export type PriceOptions = {
  /** The panel's input mode (frames / references / extend…), for routing. */
  inputMode?: string
  /** Price this workflow instead of routing (the server passes the one it resolved). */
  workflowId?: string
  /**
   * Characters of the trimmed prompt, for `per_character` rules (text to
   * speech). Unknown counts as one character, the shortest billable text.
   */
  textLength?: number
}

type Settings = Readonly<Record<string, unknown>>
type Rate = { when?: Record<string, string | number | boolean>; usd: number }

/** Durations within this of a whole second do not round up (float noise). */
const SECOND_EPSILON = 1e-3
/** The shortest source when nothing is attached yet (Genjutsu and edits accept 3–4 s). */
const DEFAULT_MIN_SOURCE_SECONDS = 1

/** USD → credits: ceil(usd × markup / creditUsd), immune to float noise. */
export function creditsForUsd(
  usd: number,
  rules: Pick<PricingRules, "markup" | "creditUsd">
): number {
  if (!(usd > 0)) return 0
  const raw = (usd * rules.markup) / rules.creditUsd
  return Math.ceil(Math.round(raw * 1e6) / 1e6)
}

/** Whole billable seconds: rounded up, but 8.0000001 s stays 8. */
export function billableSeconds(seconds: number): number {
  return Math.max(0, Math.ceil(seconds - SECOND_EPSILON))
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

function sameValue(actual: unknown, expected: unknown): boolean {
  return actual !== undefined && String(actual) === String(expected)
}

/** The first entry whose `when` values all equal the settings; null when none does. */
export function matchRate<T extends { when?: Record<string, unknown> }>(
  rates: readonly T[] | undefined,
  settings: Settings
): T | null {
  for (const rate of rates ?? []) {
    const when = rate.when ?? {}
    if (
      Object.entries(when).every(([key, value]) =>
        sameValue(settings[key], value)
      )
    )
      return rate
  }
  return null
}

function positiveNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null
}

function money(usd: number): string {
  return `$${Number(usd.toFixed(6))}`
}

/**
 * `units`: what the rule counts, the unit a consumer reference is priced
 * in (output seconds, source seconds, images, or 1 run).
 */
type RuleResult = {
  usd: number
  basis: string
  missingDurations: number
  units: number
  /** token_reserve: the reserve's token breakdown. */
  tokens?: TokenUsage
}

type TokenRates = Extract<
  PricingRuleInput,
  { type: "token_reserve" }
>["usdPerMillion"]

/**
 * GPT Image output tokens for one image (OpenAI's image generation guide,
 * its output-token calculator, retrieved 2026-10-25): the long side gets
 * the quality's patch count, the short side that count scaled by the aspect
 * ratio (rounded half to even), and the patch grid is weighted by the pixel
 * count. 1024×1024 at GPT Image 2.5's 16 / 24 / 48 / 64 / 96 patches gives
 * 196 / 439 / 1,756 / 3,122 / 7,024 tokens.
 */
export function gptImageOutputTokens(
  patches: number,
  width: number,
  height: number
): number {
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  const scaled = patches / (long / short)
  const whole = Math.floor(scaled)
  const shortPatches =
    scaled - whole === 0.5 ? whole + (whole % 2) : Math.round(scaled)
  const grid =
    (width >= height ? patches : shortPatches) *
    (width >= height ? shortPatches : patches)
  return Math.ceil((grid * (2e6 + width * height)) / 4e6)
}

/** "1536x1024" → its width and height; null for anything else ("auto"). */
export function parseImageSize(
  value: unknown
): { width: number; height: number } | null {
  const match = /^(\d{2,5})x(\d{2,5})$/.exec(String(value ?? ""))
  if (!match) return null
  const width = Number(match[1])
  const height = Number(match[2])
  return width > 0 && height > 0 ? { width, height } : null
}

/** USD of a token count at per-1M rates, rounded to 6 places. */
export function tokensUsd(tokens: TokenUsage, rates: TokenRates): number {
  return round6(
    (tokens.textInput * rates.textInput +
      tokens.imageInput * rates.imageInput +
      tokens.imageOutput * rates.imageOutput +
      tokens.textOutput * rates.textOutput) /
      1e6
  )
}

/** The most tokens a request under a token_reserve rule can use. */
export function reserveTokens(
  rule: Extract<PricingRuleInput, { type: "token_reserve" }>,
  settings: Settings,
  media: readonly PriceMedia[],
  textLength: number | undefined
): { tokens: TokenUsage; images: number } | null {
  const patches =
    rule.outputPatches[String(settings[rule.qualitySetting ?? "quality"])]
  const size = parseImageSize(settings[rule.sizeSetting ?? "size"])
  if (!patches || !size) return null
  const images = rule.countSetting
    ? Math.max(1, Math.floor(positiveNumber(settings[rule.countSetting]) ?? 1))
    : 1
  const roles = rule.inputImageRoles ?? ["reference"]
  const inputs = media.filter(
    (item) => roles.includes(item.role) && (!item.kind || item.kind === "image")
  ).length
  const characters = Math.max(1, Math.floor(textLength ?? 1))
  return {
    images,
    tokens: {
      textInput:
        Math.ceil(characters * (rule.textTokensPerChar ?? 3)) +
        (rule.textTokensOverhead ?? 64),
      imageInput: inputs * rule.inputImageTokens,
      imageOutput:
        gptImageOutputTokens(patches, size.width, size.height) * images,
      textOutput: (rule.outputTextTokens ?? 0) * images,
    },
  }
}

type MediaSeconds = { total: number; missing: number; count: number }

function mediaSeconds(
  media: readonly PriceMedia[],
  roles: readonly MediaRole[],
  options: { cap?: number; whole: boolean; assume: number }
): MediaSeconds {
  let total = 0
  let missing = 0
  let count = 0
  for (const item of media) {
    if (!roles.includes(item.role)) continue
    if (item.kind && item.kind !== "video") continue
    count++
    let seconds = positiveNumber(item.durationSec)
    if (seconds === null) {
      missing++
      seconds = options.assume
    }
    if (options.cap !== undefined) seconds = Math.min(seconds, options.cap)
    total += options.whole ? billableSeconds(seconds) : seconds
  }
  return { total, missing, count }
}

/**
 * Higgsfield's USD cost of one request under `rule`, or null when the rule
 * has no rate for these settings (that configuration is not sold).
 */
export function usdForRule(
  rule: PricingRuleInput,
  settings: Settings,
  media: readonly PriceMedia[],
  context: { textLength?: number } = {}
): RuleResult | null {
  switch (rule.type) {
    case "token_reserve": {
      const reserve = reserveTokens(rule, settings, media, context.textLength)
      if (!reserve) return null
      const { tokens } = reserve
      return {
        usd: tokensUsd(tokens, rule.usdPerMillion),
        basis: `up to ${(tokens.imageOutput + tokens.textOutput).toLocaleString("en-US")} output + ${(tokens.textInput + tokens.imageInput).toLocaleString("en-US")} input tokens`,
        missingDurations: 0,
        units: reserve.images,
        tokens,
      }
    }
    case "per_character": {
      const rate = matchRate(rule.rates, settings)
      if (!rate) return null
      const characters = Math.max(1, Math.floor(context.textLength ?? 1))
      return {
        usd: (rate.usd * characters) / 1000,
        basis: `${characters.toLocaleString("en-US")} characters × ${money(rate.usd)}/1k`,
        missingDurations: 0,
        units: characters / 1000,
      }
    }
    case "flat":
      return {
        usd: rule.usd,
        basis: `${money(rule.usd)} per run`,
        missingDurations: 0,
        units: 1,
      }
    case "per_image": {
      const rate = matchRate(rule.rates, settings)
      if (!rate) return null
      const count = rule.countSetting
        ? Math.max(
            1,
            Math.floor(positiveNumber(settings[rule.countSetting]) ?? 1)
          )
        : 1
      return {
        usd: rate.usd * count,
        basis:
          count === 1
            ? `${money(rate.usd)} per image`
            : `${count} images × ${money(rate.usd)}`,
        missingDurations: 0,
        units: count,
      }
    }
    case "per_second": {
      const rate = matchRate(rule.rates, settings)
      const seconds = positiveNumber(
        settings[rule.durationSetting ?? "duration"]
      )
      if (!rate || seconds === null) return null
      return {
        usd: rate.usd * seconds,
        basis: `${seconds} s × ${money(rate.usd)}/s`,
        missingDurations: 0,
        units: seconds,
      }
    }
    case "per_source_second": {
      const rate = matchRate(rule.rates, settings)
      if (!rate) return null
      const assume = rule.minSourceSeconds ?? DEFAULT_MIN_SOURCE_SECONDS
      const sources = mediaSeconds(media, rule.sourceRoles ?? ["source"], {
        cap: rule.maxSourceSeconds,
        whole: true,
        assume,
      })
      // Nothing attached yet: the shortest source the model takes.
      const seconds =
        sources.count > 0 ? sources.total : billableSeconds(assume)
      const missing = sources.count > 0 ? sources.missing : 1
      return {
        usd: rate.usd * seconds,
        basis: `${seconds} source s × ${money(rate.usd)}/s`,
        missingDurations: missing,
        units: seconds,
      }
    }
    case "seedance_tokens": {
      const rate = matchRate(rule.rates, settings)
      const pixels = matchRate(rule.pixels, settings)
      if (!rate || !pixels) return null
      const assume = 4
      const input = mediaSeconds(
        media,
        rule.inputRoles ?? ["source", "video"],
        {
          whole: false,
          assume,
        }
      )
      let output: number
      let missing = input.missing
      if (rule.outputFromSource) {
        const source = mediaSeconds(media, ["source"], { whole: false, assume })
        output = source.count > 0 ? source.total : assume
        if (source.count === 0) missing++
      } else {
        const seconds = positiveNumber(
          settings[rule.durationSetting ?? "duration"]
        )
        if (seconds === null) return null
        output = seconds
      }
      const fps = rule.fps ?? 24
      const divisor = rule.divisor ?? 1024
      const tokens = Math.ceil(
        Math.round(
          ((pixels.value * (input.total + output) * fps) / divisor) * 1e6
        ) / 1e6
      )
      return {
        usd: (tokens / 1000) * rate.usd,
        basis: `${tokens.toLocaleString("en-US")} video tokens × ${money(rate.usd)}/1k`,
        missingDurations: missing,
        units: output,
      }
    }
  }
}

/** Rules → the rule for one workflow of a model. */
export function ruleForWorkflow(
  model: ModelPriceRules,
  workflowId: string
): PricingRuleInput {
  return model.workflows?.[workflowId] ?? model.rule
}

function entryFor(model: string | ModelEntry): CatalogEntry | undefined {
  if (typeof model !== "string") return model
  return MODELS.find((entry) => entry.id === model)
}

/** Media → the plane's role map, for routing (URLs do not matter here). */
function planeMedia(media: readonly PriceMedia[]): GenerationPlane["media"] {
  const out: GenerationPlane["media"] = {}
  media.forEach((item, index) => {
    const list = (out[item.role] ??= [])
    list.push({ id: `m${index}`, url: "", role: item.role, kind: item.kind })
  })
  return out
}

/** Accepts the plane's role map as well as a flat list. */
export function toPriceMedia(
  media: readonly PriceMedia[] | GenerationPlane["media"] | undefined
): PriceMedia[] {
  if (!media) return []
  if (Array.isArray(media)) return [...(media as readonly PriceMedia[])]
  return Object.values(media as GenerationPlane["media"]).flatMap((items) =>
    (items ?? []).map((item) => {
      const duration = (item as { durationSec?: unknown }).durationSec
      return {
        role: item.role,
        ...(item.kind ? { kind: item.kind } : {}),
        ...(typeof duration === "number" ? { durationSec: duration } : {}),
      }
    })
  )
}

/** True when the model has an enabled price (models without one are hidden). */
export function isModelPriced(modelId: string, rules: PricingRules): boolean {
  return rules.models[modelId]?.enabled === true
}

/**
 * The price of one request, or null when the model (or this configuration
 * of it) has no price: the model is unavailable.
 *
 * `settings` may be raw UI values; they are normalized against the workflow
 * exactly as the server does (clamped, defaults filled in).
 */
export function priceFor(
  model: string | ModelEntry,
  settings: Settings,
  media: readonly PriceMedia[] | GenerationPlane["media"],
  rules: PricingRules,
  options: PriceOptions = {}
): PriceQuote | null {
  const entry = entryFor(model)
  if (!entry) return null
  const modelRules = rules.models[entry.id]
  if (!modelRules?.enabled) return null
  if (!(rules.markup > 0) || !(rules.creditUsd > 0)) return null
  const items = toPriceMedia(media)

  let workflow: Workflow | undefined
  if (options.workflowId) {
    workflow = entry.workflows.find((w) => w.id === options.workflowId)
  } else {
    let inputMode = options.inputMode
    if (inputMode && !entry.mediaModes?.some((mode) => mode.id === inputMode))
      inputMode = undefined
    workflow = findWorkflow(entry, {
      inputMode,
      media: planeMedia(items),
      settings: { ...settings },
    })
  }
  if (!workflow) return null

  const normalized: Record<string, SettingValue> = parseWorkflowSettings(
    entry,
    workflow,
    { ...settings },
    "clamp"
  )
  const rule = ruleForWorkflow(modelRules, workflow.id)
  const priced = withShotSeconds(entry, workflow, rule, normalized)
  const result = usdForRule(rule, priced, items, {
    ...(options.textLength !== undefined
      ? { textLength: options.textLength }
      : {}),
  })
  if (!result) return null
  const usd = round6(result.usd)
  const point = referencePoint(modelRules.reference, workflow.id, priced)
  const hfUsd = point ? round6(point.usdPerUnit * result.units) : undefined
  return {
    ...creditsFor(usd, hfUsd, rules),
    usd,
    ...(hfUsd !== undefined ? { hfUsd } : {}),
    basis: result.basis,
    workflowId: workflow.id,
    missingDurations: result.missingDurations,
    ...(result.tokens ? { upTo: true as const, tokens: result.tokens } : {}),
  }
}

type ReferencePoint = PriceReferenceInput["points"][number]

/** The consumer reference point for this workflow and these settings, if any. */
export function referencePoint(
  reference: PriceReferenceInput | undefined,
  workflowId: string,
  settings: Settings
): ReferencePoint | null {
  const points = (reference?.points ?? []).filter(
    (point) => !point.workflows || point.workflows.includes(workflowId)
  )
  return matchRate(points, settings)
}

/** ceil(usd × creditsPerUsd), immune to float noise. */
function creditsAt(usd: number, creditsPerUsd: number): number {
  if (!(usd > 0) || !(creditsPerUsd > 0)) return 0
  return Math.ceil(Math.round(usd * creditsPerUsd * 1e6) / 1e6)
}

/**
 * The price of a run that costs `usd` on the API and `hfUsd` on
 * higgsfield.ai (decision 13.31): max(target, floor). The `/estimate`
 * guard prices the platform's estimate with the same function.
 */
export function creditsFor(
  usd: number,
  hfUsd: number | undefined,
  rules: Pick<
    PricingRules,
    "markup" | "creditUsd" | "targetShare" | "floorCreditsPerUsd"
  >
): Pick<PriceQuote, "credits" | "targetCredits" | "floorCredits" | "pricedBy"> {
  const referenced = hfUsd !== undefined && hfUsd > 0 && rules.targetShare > 0
  const targetCredits = referenced
    ? creditsAt(hfUsd * rules.targetShare, 1 / rules.creditUsd)
    : creditsForUsd(usd, rules)
  const floorCredits =
    rules.floorCreditsPerUsd > 0 ? creditsAt(usd, rules.floorCreditsPerUsd) : 0
  const floorBound = floorCredits > targetCredits
  return {
    credits: floorBound ? floorCredits : targetCredits,
    targetCredits,
    floorCredits,
    pricedBy: floorBound ? "floor" : referenced ? "target" : "markup",
  }
}

/**
 * Multi-shot runs (Kling 3.0, O3) last as long as their shots together, and
 * Higgsfield bills that sum (usage notes): while a shot list is on and not
 * empty, it stands in for the duration setting the rule reads.
 */
function withShotSeconds(
  entry: CatalogEntry,
  workflow: Workflow,
  rule: PricingRuleInput,
  settings: Record<string, SettingValue>
): Record<string, SettingValue> {
  if (rule.type !== "per_second" && rule.type !== "seedance_tokens")
    return settings
  for (const [key, field] of Object.entries(
    effectiveSettings(entry, workflow)
  )) {
    if (field.type !== "shots" || !dependencyMet(field, settings)) continue
    const seconds = shotsDuration(shotsOf(settings[key]))
    if (seconds > 0)
      return { ...settings, [rule.durationSetting ?? "duration"]: seconds }
  }
  return settings
}

/** Ordered numeric values a duration-like field can take, smallest first. */
function smallestValue(entry: CatalogEntry, workflow: Workflow, key: string) {
  const field = workflow.settings?.[key] ?? entry.settings[key]
  if (!field) return undefined
  if (field.type === "range") return field.min
  if (field.type === "enum") {
    const numbers = field.values.map(Number).filter((n) => Number.isFinite(n))
    return numbers.length ? Math.min(...numbers) : undefined
  }
  return undefined
}

/**
 * The cheapest price the model can run at ("from ✦N" in the picker): every
 * workflow at its defaults and at each rate's settings, with the shortest
 * duration, one image and the shortest accepted source. Null when no
 * configuration has a price.
 */
export function fromPrice(
  model: string | ModelEntry,
  rules: PricingRules
): { credits: number; usd: number } | null {
  const entry = entryFor(model)
  const modelRules = entry ? rules.models[entry.id] : undefined
  if (!entry || !modelRules?.enabled) return null
  let best: { credits: number; usd: number } | null = null
  for (const workflow of entry.workflows) {
    const rule = ruleForWorkflow(modelRules, workflow.id)
    const variants: Record<string, unknown>[] = [{}]
    const rates =
      rule.type === "flat" || rule.type === "token_reserve"
        ? []
        : ((rule.rates as readonly Rate[] | undefined) ?? [])
    if (rule.type === "token_reserve")
      for (const quality of Object.keys(rule.outputPatches))
        variants.push({ [rule.qualitySetting ?? "quality"]: quality })
    for (const rate of rates) if (rate.when) variants.push({ ...rate.when })
    for (const point of modelRules.reference?.points ?? [])
      if (
        point.when &&
        (!point.workflows || point.workflows.includes(workflow.id))
      )
        variants.push({ ...point.when })
    if (rule.type === "seedance_tokens")
      for (const pixels of rule.pixels ?? [])
        if (pixels.when) variants.push({ ...pixels.when })
    const shortest: Record<string, unknown> = {}
    if (rule.type === "per_second" || rule.type === "seedance_tokens") {
      const key = rule.durationSetting ?? "duration"
      const min = smallestValue(entry, workflow, key)
      if (min !== undefined) shortest[key] = min
    }
    if (rule.type === "per_image" && rule.countSetting) {
      const min = smallestValue(entry, workflow, rule.countSetting)
      if (min !== undefined) shortest[rule.countSetting] = min
    }
    const media: PriceMedia[] = (workflow.requiredRoles ?? []).map((role) => ({
      role,
    }))
    for (const variant of variants) {
      const quote = priceFor(entry, { ...variant, ...shortest }, media, rules, {
        workflowId: workflow.id,
      })
      if (quote && (!best || quote.credits < best.credits))
        best = { credits: quote.credits, usd: quote.usd }
    }
  }
  return best
}
