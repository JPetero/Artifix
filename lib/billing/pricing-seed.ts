import type {
  CatalogEntry,
  SettingField,
  Workflow,
} from "@/generation/catalog/types"
import type { MediaRole } from "@/generation/catalog/types"
import { isProviderId, platformOf } from "@/generation/catalog/platforms"
import type { PriceReference, PricingRule } from "@/lib/db/schemas"

import { PROVIDER_PRICES } from "./provider-pricing"

/**
 * Builds the `model_pricing` seed (decision 13.13) from the public console
 * price list snapshot (docs/research/console-2026-10-24/pricing-p1.json,
 * the current sale column) for every catalog entry and workflow. Pure:
 * scripts/seed-pricing.ts reads the JSON and writes the result, and the
 * tests run it directly.
 *
 * The snapshot lists sample configurations, not a full matrix, so gaps are
 * filled by one rule (decision 13.28): **never price below a sample**.
 * - A setting value with its own sample uses it; several samples for one
 *   value (they differ in something the list does not name, such as sound
 *   or duration) take the highest.
 * - A value between or below the samples takes the next sample above it
 *   (an upper bound). A value above every sample has no price, so that
 *   configuration is unavailable until the owner prices it.
 * - Documented prices fill paths the snapshot lacks (Genjutsu Restyle).
 * - Seedance 2.5 uses its documented video-token formula; Seedance 2.0's
 *   720p and 1080p scale the 480p sample by pixel area (an upper bound: its
 *   4k sample is far below that line).
 * Models whose paths have no price at all are seeded `enabled: false`
 * (hidden), and reported.
 *
 * Each document also carries Higgsfield's consumer price as its
 * `reference` (decision 13.31), from
 * docs/research/higgsfield-consumer-prices.json: the base of the
 * 30%-under target in lib/billing/price.ts.
 */

export const SNAPSHOT_DATE = "2026-10-24"
export const SNAPSHOT_SOURCE = `console ${SNAPSHOT_DATE} (sale)`

export type SnapshotOption = {
  amount: string
  original_amount?: string | null
  unit: string
  configuration?: {
    resolution?: string | null
    duration_seconds?: number | null
    batch_size?: number | null
    quality?: string | null
    aspect_ratio?: string | null
  }
}

export type SnapshotMode = {
  slug: string
  pricing?: {
    primary?: SnapshotOption & { qualifier?: string }
    options?: SnapshotOption[]
  }
}

export type PricingSnapshot = {
  results: { modes?: SnapshotMode[] }[]
}

export type SeedDoc = {
  modelId: string
  rule: PricingRule
  workflows: Record<string, PricingRule>
  reference?: PriceReference
  source: string
  notes: string[]
  enabled: boolean
}

/** docs/research/higgsfield-consumer-prices.json (the parts the seed reads). */
export type ConsumerPrices = {
  capturedAt?: string
  referenceCredit: { usdPerCredit: number; plan?: string; interval?: string }
  models: Record<
    string,
    {
      status: "reference" | "no reference"
      points?: {
        workflows?: string[]
        when?: Record<string, string | number | boolean>
        credits: number
        /** Output (or source) seconds the credits buy; absent: per image or run. */
        seconds?: number
        label?: string
      }[]
    }
  >
}

/**
 * The consumer reference for one model: each point's credits in USD per
 * unit of the model's rule (per second when the site prices N seconds).
 */
export function referenceFor(
  modelId: string,
  consumer: ConsumerPrices | undefined
): PriceReference | undefined {
  const model = consumer?.models[modelId]
  const perCredit = consumer?.referenceCredit.usdPerCredit
  if (!model || model.status !== "reference" || !model.points?.length)
    return undefined
  if (!perCredit || !(perCredit > 0)) return undefined
  const { plan = "the reference plan", interval = "" } =
    consumer.referenceCredit
  const at = `${plan} ${interval}`.trim()
  return {
    source: `higgsfield.ai ${consumer.capturedAt ?? ""} (${at}, $${perCredit}/credit)`,
    points: model.points.map((point) => ({
      ...(point.workflows?.length ? { workflows: [...point.workflows] } : {}),
      when: { ...(point.when ?? {}) },
      usdPerUnit: round7((point.credits * perCredit) / (point.seconds ?? 1)),
      ...(point.label ? { label: point.label } : {}),
    })),
  }
}

export type SeedReport = {
  docs: SeedDoc[]
  /** Models seeded `enabled: false`, with the reason. */
  hidden: { modelId: string; reason: string }[]
}

/**
 * Documented per-source-second prices for a path the snapshot lacks
 * (docs/model-catalog.md §7.1; approximate, list prices).
 */
const DOCUMENTED: Readonly<
  Record<string, { rates: Record<string, number>; source: string }>
> = {
  "higgsfield/genjutsu/restyle/v1.0": {
    rates: { "480p": 0.318, "720p": 0.681, "1080p": 1.632 },
    source: `docs ${SNAPSHOT_DATE} (Genjutsu Restyle, approximate)`,
  },
}

/** Source-length limits for rules billed per source second (docs). */
function sourceLimits(path: string): {
  min: number
  max?: number
} {
  if (path.startsWith("higgsfield/genjutsu/")) return { min: 4, max: 30 }
  if (path.includes("motion-control")) return { min: 3, max: 30 }
  return { min: 3 }
}

/** Seedance output pixels by resolution (16:9 at 854×480, 1280×720, 1920×1080). */
export const SEEDANCE_PIXELS = {
  "480p": 854 * 480,
  "720p": 1280 * 720,
  "1080p": 1920 * 1080,
} as const

const TOKENS_FPS = 24
const TOKENS_DIVISOR = 1024

const HEIGHT: Readonly<Record<string, number>> = {
  "360p": 360,
  "480p": 480,
  "540p": 540,
  "720p": 720,
  "768p": 768,
  "1k": 1024,
  "1080p": 1080,
  "2k": 1440,
  "4k": 2160,
}

function heightOf(value: string | null | undefined): number | undefined {
  return value ? HEIGHT[value.toLowerCase()] : undefined
}

function round7(value: number): number {
  return Number(value.toPrecision(7))
}

function amount(option: SnapshotOption): number {
  return Number(option.amount)
}

function options(mode: SnapshotMode): SnapshotOption[] {
  const list = mode.pricing?.options?.length
    ? mode.pricing.options
    : mode.pricing?.primary
      ? [mode.pricing.primary]
      : []
  return list.filter((option) => Number.isFinite(amount(option)))
}

function fieldOf(
  entry: CatalogEntry,
  workflow: Workflow,
  key: string
): SettingField | undefined {
  return workflow.settings?.[key] ?? entry.settings[key]
}

/** The catalog setting key sent as `apiField`, or used in `when` under that name. */
function settingFor(workflow: Workflow, apiField: string): string | undefined {
  const param = Object.entries(workflow.params).find(
    ([, field]) => field === apiField
  )?.[0]
  if (param) return param
  if (workflow.when && apiField in workflow.when) return apiField
  return undefined
}

function enumValues(field: SettingField | undefined): string[] {
  return field?.type === "enum" ? [...field.values] : []
}

function maxOf(list: SnapshotOption[]): number {
  return Math.max(...list.map(amount))
}

/**
 * Rates keyed by the resolution setting: a sample per value, else the next
 * sample above (upper bound); values above every sample are left out.
 */
function resolutionRates(
  values: string[],
  key: string,
  list: SnapshotOption[],
  notes: string[]
): { when: Record<string, string>; usd: number }[] {
  const byHeight = new Map<number, SnapshotOption[]>()
  for (const option of list) {
    const height = heightOf(option.configuration?.resolution)
    if (height === undefined) continue
    byHeight.set(height, [...(byHeight.get(height) ?? []), option])
  }
  const heights = [...byHeight.keys()].sort((a, b) => a - b)
  const rates: { when: Record<string, string>; usd: number }[] = []
  for (const value of values) {
    const height = heightOf(value)
    if (height === undefined) continue
    const exact = byHeight.get(height)
    if (exact) {
      rates.push({ when: { [key]: value }, usd: maxOf(exact) })
      continue
    }
    const above = heights.find((h) => h > height)
    if (above === undefined) {
      notes.push(`${key} ${value}: no sample at or above it, so not sold`)
      continue
    }
    const sample = list.find(
      (o) => heightOf(o.configuration?.resolution) === above
    )?.configuration?.resolution
    notes.push(`${key} ${value}: priced at the ${sample} sample (upper bound)`)
    rates.push({ when: { [key]: value }, usd: maxOf(byHeight.get(above)!) })
  }
  return rates
}

type Built = { rule: PricingRule; source: string; notes: string[] }

function seedanceTokens(workflow: Workflow, list: SnapshotOption[]): Built {
  const notes = [
    "Seedance video-token formula (console pricing_description): tokens = ceil(h × w × (input video s + output s) × 24 / 1024); the token rate per 1k is the sale sample per second ÷ its 16:9 tokens per second",
  ]
  const perK = (option: SnapshotOption) => {
    const resolution = option.configuration?.resolution?.toLowerCase() as
      keyof typeof SEEDANCE_PIXELS | undefined
    const pixels = resolution ? SEEDANCE_PIXELS[resolution] : undefined
    if (!pixels) return undefined
    return round7(
      (amount(option) / ((pixels * TOKENS_FPS) / TOKENS_DIVISOR)) * 1000
    )
  }
  const hd = list.find((o) => o.configuration?.resolution === "1080p")
  const sd = list.find((o) => o.configuration?.resolution === "480p")
  const rates: { when: Record<string, string>; usd: number }[] = []
  if (hd && perK(hd))
    rates.push({ when: { resolution: "1080p" }, usd: perK(hd)! })
  // The formula prices 480p and 720p at one token rate.
  if (sd && perK(sd)) rates.push({ when: {}, usd: perK(sd)! })
  const hasDuration = settingFor(workflow, "duration") !== undefined
  if (!hasDuration)
    notes.push("no duration: the output is as long as the source video")
  return {
    rule: {
      type: "seedance_tokens",
      rates,
      durationSetting: settingFor(workflow, "duration") ?? "duration",
      fps: TOKENS_FPS,
      divisor: TOKENS_DIVISOR,
      pixels: Object.entries(SEEDANCE_PIXELS).map(([resolution, value]) => ({
        when: { resolution },
        value,
      })),
      inputRoles: ["source", "video"],
      ...(hasDuration ? {} : { outputFromSource: true }),
    },
    source: SNAPSHOT_SOURCE,
    notes,
  }
}

function seedance2(workflow: Workflow, list: SnapshotOption[]): Built {
  const sd = list.find((o) => o.configuration?.resolution === "480p")
  const uhd = list.find((o) => o.configuration?.resolution === "4k")
  const base = sd ? amount(sd) : undefined
  const rates: { when: Record<string, string>; usd: number }[] = []
  const notes: string[] = []
  if (base !== undefined) {
    rates.push({ when: { resolution: "480p" }, usd: base })
    for (const resolution of ["720p", "1080p"] as const) {
      rates.push({
        when: { resolution },
        usd: round7(
          (base * SEEDANCE_PIXELS[resolution]) / SEEDANCE_PIXELS["480p"]
        ),
      })
      notes.push(
        `${resolution}: the 480p sample scaled by pixel area (upper bound; the 4k sample is far below that line)`
      )
    }
  }
  if (uhd) rates.push({ when: { resolution: "4k" }, usd: amount(uhd) })
  return {
    rule: {
      type: "per_second",
      rates,
      durationSetting: settingFor(workflow, "duration") ?? "duration",
    },
    source: SNAPSHOT_SOURCE,
    notes,
  }
}

/** Kling's quality setting (API `mode`) offers 4k on paths with no 4k sample. */
function modeRates(
  entry: CatalogEntry,
  workflow: Workflow,
  rates: { when: Record<string, string | number | boolean>; usd: number }[],
  notes: string[]
) {
  const key = settingFor(workflow, "mode")
  if (!key || workflow.path.includes("/4k/")) return rates
  const values = enumValues(fieldOf(entry, workflow, key))
  if (!values.includes("4k")) return rates
  notes.push(`${key} 4k: no public price, so not sold`)
  return values
    .filter((value) => value !== "4k")
    .flatMap((value) =>
      rates.map((rate) => ({
        when: { ...rate.when, [key]: value },
        usd: rate.usd,
      }))
    )
}

/** Rates by duration, when the samples cover every value of an enum duration. */
function durationRates(
  entry: CatalogEntry,
  workflow: Workflow,
  list: SnapshotOption[]
): { when: Record<string, number>; usd: number }[] | null {
  const key = settingFor(workflow, "duration")
  if (!key) return null
  const values = enumValues(fieldOf(entry, workflow, key)).map(Number)
  const durations = new Set(list.map((o) => o.configuration?.duration_seconds))
  if (durations.size < 2 || !values.length) return null
  if (!values.every((value) => durations.has(value))) return null
  return values.map((value) => ({
    when: { [key]: value },
    usd: maxOf(list.filter((o) => o.configuration?.duration_seconds === value)),
  }))
}

function deriveRule(
  entry: CatalogEntry,
  workflow: Workflow,
  mode: SnapshotMode | undefined
): Built | { missing: string } {
  const path = workflow.path
  if (!mode) {
    const documented = DOCUMENTED[path]
    if (!documented) return { missing: `${path} is not in the price list` }
    const key = settingFor(workflow, "resolution") ?? "resolution"
    const limits = sourceLimits(path)
    return {
      rule: {
        type: "per_source_second",
        rates: Object.entries(documented.rates).map(([value, usd]) => ({
          when: { [key]: value },
          usd,
        })),
        sourceRoles: ["source"],
        ...(limits.max ? { maxSourceSeconds: limits.max } : {}),
        minSourceSeconds: limits.min,
      },
      source: documented.source,
      notes: ["documented list price; the snapshot has no sale price for it"],
    }
  }
  const list = options(mode)
  if (!list.length) return { missing: `${path} has no price options` }
  const unit = list[0]!.unit
  if (path.startsWith("bytedance/seedance-2.5/"))
    return seedanceTokens(workflow, list)
  if (path.startsWith("bytedance/seedance-2.0/"))
    return seedance2(workflow, list)

  const notes: string[] = []
  type Rate = { when: Record<string, string | number | boolean>; usd: number }
  let rates: Rate[]
  const resolutionKey = settingFor(workflow, "resolution")
  const qualityKey = settingFor(workflow, "quality")
  const sampleQualities = list.some((o) => o.configuration?.quality)
  if (qualityKey && resolutionKey && sampleQualities) {
    // Image models priced by resolution × quality: exact samples, then the
    // most expensive sample for every other combination.
    rates = list
      .filter((o) => o.configuration?.resolution && o.configuration.quality)
      .map((o) => ({
        when: {
          [resolutionKey]: o.configuration!.resolution!,
          [qualityKey]: o.configuration!.quality!,
        },
        usd: amount(o),
      }))
    rates.push({ when: {}, usd: maxOf(list) })
    notes.push(
      `${resolutionKey} × ${qualityKey} combinations without a sample: the highest sample (upper bound)`
    )
  } else {
    const byDuration = durationRates(entry, workflow, list)
    // A workflow selected by its resolution (`when`) only ever sees that value.
    const selected = resolutionKey ? workflow.when?.[resolutionKey] : undefined
    const values = resolutionKey
      ? selected !== undefined
        ? [selected]
        : enumValues(fieldOf(entry, workflow, resolutionKey))
      : []
    const sampled = list.some((o) => heightOf(o.configuration?.resolution))
    if (byDuration) {
      rates = byDuration
      notes.push("rates by duration, from the samples")
    } else if (resolutionKey && values.length && sampled) {
      rates = resolutionRates(values, resolutionKey, list, notes)
    } else {
      rates = [{ when: {}, usd: maxOf(list) }]
      if (new Set(list.map(amount)).size > 1)
        notes.push(
          "the samples differ in something the list does not name: the highest one (upper bound)"
        )
    }
  }
  rates = modeRates(entry, workflow, rates, notes)
  if (!rates.length) return { missing: `${path}: no setting value has a price` }

  if (unit === "image") {
    const count = settingFor(workflow, "batch_size")
    return {
      rule: {
        type: "per_image",
        rates: rates.map((r) => ({ when: r.when, usd: r.usd })),
        ...(count ? { countSetting: count } : {}),
      },
      source: SNAPSHOT_SOURCE,
      notes,
    }
  }
  const duration = settingFor(workflow, "duration")
  if (duration)
    return {
      rule: {
        type: "per_second",
        rates: rates.map((r) => ({ when: r.when, usd: r.usd })),
        durationSetting: duration,
      },
      source: SNAPSHOT_SOURCE,
      notes,
    }
  // No duration parameter: the output follows the source video.
  const limits = sourceLimits(path)
  const sourceRoles: MediaRole[] = ["source"]
  notes.push("billed per second of the source video (the output follows it)")
  return {
    rule: {
      type: "per_source_second",
      rates: rates.map((r) => ({ when: r.when, usd: r.usd })),
      sourceRoles,
      ...(limits.max ? { maxSourceSeconds: limits.max } : {}),
      minSourceSeconds: limits.min,
    },
    source: SNAPSHOT_SOURCE,
    notes,
  }
}

/** Z-Image Turbo: the docs say `prompt_extend: true` uses a higher, unlisted tier. */
function applyDocumentedExceptions(workflow: Workflow, built: Built): Built {
  if (workflow.path !== "z-image/turbo" || built.rule.type !== "per_image")
    return built
  const key = settingFor(workflow, "prompt_extend")
  if (!key) return built
  return {
    ...built,
    rule: {
      ...built.rule,
      rates: built.rule.rates.map((rate) => ({
        when: { ...rate.when, [key]: false },
        usd: rate.usd,
      })),
    },
    notes: [
      ...built.notes,
      `${key} on: the docs name an enhanced price tier the list does not show, so not sold`,
    ],
  }
}

/** A direct-provider entry's document: its provider's rule for every workflow. */
function providerSeed(
  entry: CatalogEntry,
  consumer: ConsumerPrices | undefined,
  hidden: SeedReport["hidden"]
): SeedDoc {
  const price = PROVIDER_PRICES[entry.id]
  const reference = referenceFor(entry.id, consumer)
  if (!price) {
    hidden.push({ modelId: entry.id, reason: "no provider price" })
    return {
      modelId: entry.id,
      rule: { type: "flat", usd: 0 },
      workflows: {},
      ...(reference ? { reference } : {}),
      source: "provider pricing page",
      notes: ["no provider price recorded"],
      enabled: false,
    }
  }
  return {
    modelId: entry.id,
    rule: price.rule,
    workflows: Object.fromEntries(
      entry.workflows.map((workflow) => [
        workflow.id,
        price.workflows?.[workflow.id] ?? price.rule,
      ])
    ),
    ...(reference ? { reference } : {}),
    source: price.source,
    notes: [...price.notes],
    enabled: true,
  }
}

/** The seed for every entry, plus the models it hides. */
export function buildPricingSeed(
  snapshot: PricingSnapshot,
  entries: readonly CatalogEntry[],
  consumer?: ConsumerPrices
): SeedReport {
  const modes = new Map<string, SnapshotMode>()
  for (const family of snapshot.results ?? [])
    for (const mode of family.modes ?? []) modes.set(mode.slug, mode)

  const docs: SeedDoc[] = []
  const hidden: SeedReport["hidden"] = []
  for (const entry of entries) {
    // Direct providers (decision 13.33) are priced from their own pricing
    // pages (provider-pricing.ts), never from the Higgsfield snapshot.
    if (isProviderId(platformOf(entry))) {
      docs.push(providerSeed(entry, consumer, hidden))
      continue
    }
    const workflows: Record<string, PricingRule> = {}
    const notes: string[] = []
    const sources = new Set<string>()
    const missing: string[] = []
    for (const workflow of entry.workflows) {
      const built = deriveRule(entry, workflow, modes.get(workflow.path))
      if ("missing" in built) {
        missing.push(built.missing)
        continue
      }
      const final = applyDocumentedExceptions(workflow, built)
      workflows[workflow.id] = final.rule
      sources.add(final.source)
      for (const note of final.notes) notes.push(`${workflow.id}: ${note}`)
    }
    const first = entry.workflows.map((w) => workflows[w.id]).find(Boolean)
    // A model is sold only when every workflow has a price: a fallback rule
    // would misprice the unpriced ones.
    const enabled = missing.length === 0 && first !== undefined
    if (!enabled)
      hidden.push({
        modelId: entry.id,
        reason: [...new Set(missing)].join("; ") || "no workflow has a price",
      })
    const reference = referenceFor(entry.id, consumer)
    docs.push({
      modelId: entry.id,
      rule: first ?? { type: "flat", usd: 0 },
      workflows,
      ...(reference ? { reference } : {}),
      source: [...sources].join(" + ") || SNAPSHOT_SOURCE,
      notes: [...new Set([...notes, ...missing])],
      enabled,
    })
  }
  return { docs, hidden }
}
