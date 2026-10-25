import "server-only"

import { cache } from "react"

import type { Surface } from "@/generation/catalog/types"
import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import type { PresetDocument } from "@/lib/db/schemas"

import {
  aspectOf,
  categoryKeyOf,
  coverKindOf,
  presetHref,
  type PresetView,
} from "./types"
import { validatePreset } from "./validate"

/**
 * Effects reads (decision 6.14). Public: Effects browse signed out. Only
 * active presets whose model is still installed and whose settings still
 * parse are returned, so a catalog change can never send an invalid
 * request; such a preset reads as missing (its page 404s) and is logged.
 * A database that is unreachable answers null / [] instead of throwing.
 */

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_PRESETS = 500

export type ListPresetsOptions = {
  /** A category label ("Camera moves") or its key ("camera-moves"). */
  category?: string
  surface?: Surface
  limit?: number
}

/** The view of one stored preset, or null when it no longer validates. */
export function toPresetView(doc: PresetDocument): PresetView | null {
  try {
    const { preset, model, tab } = validatePreset(doc)
    return {
      slug: preset.slug,
      title: preset.title,
      description: preset.description ?? "",
      category: preset.category,
      categoryKey: categoryKeyOf(preset.category),
      surface: preset.surface,
      modelId: model.id,
      modelLabel: model.label,
      tab,
      ...(preset.inputMode ? { inputMode: preset.inputMode } : {}),
      promptTemplate: preset.promptTemplate,
      ...(preset.subjectHint ? { subjectHint: preset.subjectHint } : {}),
      settings: { ...preset.settings },
      inputs: (preset.inputs ?? []).map((input) => ({
        role: input.role,
        kind: input.kind,
        label: input.label,
        required: input.required,
        ...(input.hint ? { hint: input.hint } : {}),
      })),
      coverUrl: preset.coverUrl,
      coverKind: coverKindOf(preset.coverUrl),
      aspect: aspectOf(preset.settings),
      order: preset.order,
      href: presetHref(preset.surface, preset.slug),
    }
  } catch (caught) {
    console.warn(
      `[presets] skipped an invalid preset: ${caught instanceof Error ? caught.message : typeof caught}`
    )
    return null
  }
}

const readActive = cache(async (): Promise<PresetView[]> => {
  if (!isDatabaseConfigured()) return []
  try {
    const { presets } = await getCollections()
    const docs = await presets
      .find({ active: true })
      .sort({ order: 1, slug: 1 })
      .limit(MAX_PRESETS)
      .toArray()
    return docs.flatMap((doc) => toPresetView(doc) ?? [])
  } catch (caught) {
    console.error("[presets] read failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return []
  }
})

/** One active effect by slug, or null (unknown, inactive or no longer valid). */
export async function getActivePreset(
  slug: string
): Promise<PresetView | null> {
  if (typeof slug !== "string" || !SLUG.test(slug) || slug.length > 80)
    return null
  if (!isDatabaseConfigured()) return null
  try {
    const { presets } = await getCollections()
    const doc = await presets.findOne({ slug, active: true })
    return doc ? toPresetView(doc) : null
  } catch (caught) {
    console.error("[presets] read failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return null
  }
}

/** Active effects in admin order, optionally one category or surface. */
export async function listActivePresets(
  options: ListPresetsOptions = {}
): Promise<PresetView[]> {
  const { category, surface, limit } = options
  const key = category ? categoryKeyOf(category) : undefined
  const all = await readActive()
  const matching = all.filter(
    (preset) =>
      (key === undefined || preset.categoryKey === key) &&
      (surface === undefined || preset.surface === surface)
  )
  return limit !== undefined && limit >= 0 ? matching.slice(0, limit) : matching
}

/** The categories that have at least one active effect, in gallery order. */
export async function listPresetCategories(): Promise<
  { key: string; label: string; count: number }[]
> {
  const out = new Map<string, { key: string; label: string; count: number }>()
  for (const preset of await readActive()) {
    const entry = out.get(preset.categoryKey)
    if (entry) entry.count += 1
    else
      out.set(preset.categoryKey, {
        key: preset.categoryKey,
        label: preset.category,
        count: 1,
      })
  }
  return [...out.values()]
}

/** Effects to show beside one: same category first, then the rest. */
export async function listRelatedPresets(
  preset: Pick<PresetView, "slug" | "categoryKey">,
  limit = 6
): Promise<PresetView[]> {
  const others = (await readActive()).filter((p) => p.slug !== preset.slug)
  const same = others.filter((p) => p.categoryKey === preset.categoryKey)
  const rest = others.filter((p) => p.categoryKey !== preset.categoryKey)
  return [...same, ...rest].slice(0, limit)
}
