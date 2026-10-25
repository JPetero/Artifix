import { MODELS } from "@/generation/catalog"
import type { Badge, Category, ModelEntry, Surface } from "@/generation/catalog"

import { generatorHref, modelIcon, type NavMenuIcon } from "./nav-menus"

/**
 * Explore page content that comes from our catalog (brief §9 routes row,
 * ui-inventory §4.1). Cards link to the generators with `?model=`.
 */

/** The models Explore features, in order; hidden or missing ids are skipped. */
export const FEATURED_MODEL_IDS = [
  "seedance-2.5",
  "kling-4",
  "soul-2",
  "kling-3",
  "marketing-studio-image",
  "wan-3",
  "cinema-studio-4",
  "genjutsu",
] as const

export type FeaturedModel = {
  id: string
  /** Catalog family: the key of its showcase preview (decision 13.34). */
  family: string
  surface: Surface
  title: string
  description: string
  category: Category
  badges: readonly Badge[]
  href: string
  icon: NavMenuIcon
}

export function featuredModels(
  ids: readonly string[] = FEATURED_MODEL_IDS,
  models: readonly ModelEntry[] = MODELS
): FeaturedModel[] {
  return ids.flatMap((id) => {
    const model = models.find((entry) => entry.id === id)
    if (!model) return []
    return [
      {
        id: model.id,
        family: model.family,
        surface: model.surface,
        title: model.label,
        description: model.description,
        category: model.category,
        badges: model.badges ?? [],
        href: generatorHref(model.surface, model.id),
        icon: modelIcon(model),
      },
    ]
  })
}

/**
 * Video models that generate sound natively, which `/audio` links to until a
 * verified audio model exists (decision 13.21).
 */
export const SOUND_MODEL_IDS = [
  "seedance-2.5",
  "kling-3",
  "wan-3",
  "ltx-2.5-pro",
  "pixverse-6",
  "cinema-studio-4",
] as const

export type SoundModelLink = {
  id: string
  title: string
  note: string
  href: string
  icon: NavMenuIcon
}

const SOUND_NOTES: Record<(typeof SOUND_MODEL_IDS)[number], string> = {
  "seedance-2.5": "Built-in sound on every clip",
  "kling-3": "Native sound, on by default",
  "wan-3": "Native audio, up to 30 s",
  "ltx-2.5-pro": "Generated sound and camera moves",
  "pixverse-6": "Audio toggle in the settings",
  "cinema-studio-4": "Cinematic shots with native sound",
}

export function soundModelLinks(
  models: readonly ModelEntry[] = MODELS
): SoundModelLink[] {
  return SOUND_MODEL_IDS.flatMap((id) => {
    const model = models.find((entry) => entry.id === id)
    if (!model) return []
    return [
      {
        id,
        title: model.label,
        note: SOUND_NOTES[id],
        href: generatorHref("video", id),
        icon: modelIcon(model),
      },
    ]
  })
}

/** Every picker entry for the "All models" chip cloud, image first. */
export function modelChips(
  models: readonly ModelEntry[] = MODELS
): { id: string; label: string; href: string }[] {
  return (["image", "video", "audio"] as const).flatMap((surface) =>
    models
      .filter((model) => model.surface === surface)
      .map((model) => ({
        id: model.id,
        label: model.label,
        href: generatorHref(surface, model.id),
      }))
  )
}
