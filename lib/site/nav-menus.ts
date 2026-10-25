import { MODELS, entryTabs } from "@/generation/catalog"
import type { Category, ModelEntry, Surface } from "@/generation/catalog"

import type { NavMenuSurface } from "./nav"

/**
 * Mega-menu content for the Image and Video nav items (ui-inventory §3.3,
 * decision 6.2): a short "Features" column of things we actually ship and a
 * "Models" column generated from our catalog. Built on the server and handed
 * to the client header as plain data, so the catalog's mappers never reach
 * the marketing pages' bundle.
 */

/** lucide glyph names the header maps to components (kept serializable). */
export type NavIconName =
  | "image"
  | "image-edit"
  | "video"
  | "video-edit"
  | "motion"
  | "effects"
  | "portrait"
  | "cinematic"
  | "marketing"
  | "character"
  | "design"
  | "fast"
  | "general"

export type NavMenuIcon =
  { kind: "model"; src: string } | { kind: "glyph"; name: NavIconName }

export type NavMenuRow = {
  id: string
  title: string
  description: string
  href: string
  icon: NavMenuIcon
  /** Skewed corner badge (TOP before NEW), from catalog metadata. */
  badge?: "TOP" | "NEW"
}

export type NavMenu = {
  surface: NavMenuSurface
  features: NavMenuRow[]
  models: NavMenuRow[]
  /** All picker entries on this surface (the "All N models" link). */
  modelCount: number
  allModelsHref: string
}

export type NavMenus = Record<NavMenuSurface, NavMenu>

/** Models listed per menu; the rest are one click away in the picker. */
export const MENU_MODEL_LIMIT = 10

/** The generator page for a surface, optionally preselecting a model (brief §9 `?model=`). */
export function generatorHref(surface: Surface, modelId?: string): string {
  return modelId
    ? `/${surface}?model=${encodeURIComponent(modelId)}`
    : `/${surface}`
}

const CATEGORY_GLYPH: Record<Category, NavIconName> = {
  GENERAL: "general",
  CINEMATIC: "cinematic",
  FAST: "fast",
  EDIT: "image-edit",
  MOTION: "motion",
  DESIGN: "design",
  PORTRAIT: "portrait",
  MARKETING: "marketing",
  CHARACTER: "character",
}

export function modelIcon(model: ModelEntry): NavMenuIcon {
  return model.icon
    ? { kind: "model", src: `/model-icons/${model.icon}.svg` }
    : { kind: "glyph", name: CATEGORY_GLYPH[model.category] }
}

export function modelBadge(model: ModelEntry): "TOP" | "NEW" | undefined {
  const badges = model.badges ?? []
  if (badges.includes("TOP")) return "TOP"
  if (badges.includes("NEW")) return "NEW"
  return undefined
}

/**
 * Up to `limit` create-tab entries in catalog order: badged (TOP/NEW) ones
 * first, then one per provider so the column shows the range, then the rest.
 */
export function menuModels(
  surface: Surface,
  models: readonly ModelEntry[] = MODELS,
  limit = MENU_MODEL_LIMIT
): ModelEntry[] {
  const pool = models.filter(
    (model) => model.surface === surface && entryTabs(model).includes("create")
  )
  const picked = new Set<ModelEntry>()
  const providers = new Set<string>()
  const take = (model: ModelEntry) => {
    if (picked.size >= limit || picked.has(model)) return
    picked.add(model)
    providers.add(model.provider)
  }
  for (const model of pool) if (modelBadge(model)) take(model)
  for (const model of pool) if (!providers.has(model.provider)) take(model)
  for (const model of pool) take(model)
  return pool.filter((model) => picked.has(model))
}

function modelRow(model: ModelEntry): NavMenuRow {
  const badge = modelBadge(model)
  return {
    id: model.id,
    title: model.label,
    description: model.description,
    href: generatorHref(model.surface, model.id),
    icon: modelIcon(model),
    ...(badge ? { badge } : {}),
  }
}

/** The first entry of a generator tab, for the Edit / Motion feature rows. */
function firstInTab(
  models: readonly ModelEntry[],
  surface: Surface,
  tab: "edit" | "motion"
): ModelEntry | undefined {
  return models.find(
    (model) => model.surface === surface && entryTabs(model).includes(tab)
  )
}

const EFFECTS_ROW: NavMenuRow = {
  id: "effects",
  title: "Effects",
  description: "One-click looks and motion presets",
  href: "/effects",
  icon: { kind: "glyph", name: "effects" },
}

function features(
  surface: NavMenuSurface,
  models: readonly ModelEntry[]
): NavMenuRow[] {
  const rows: NavMenuRow[] = []
  const edit = firstInTab(models, surface, "edit")
  if (surface === "image") {
    rows.push({
      id: "create-image",
      title: "Create image",
      description: "Generate images from a prompt or references",
      href: generatorHref("image"),
      icon: { kind: "glyph", name: "image" },
    })
    if (edit)
      rows.push({
        id: "edit-image",
        title: "Edit image",
        description: "Rework a photo you already have",
        href: generatorHref("image", edit.id),
        icon: { kind: "glyph", name: "image-edit" },
      })
  } else {
    rows.push({
      id: "create-video",
      title: "Create video",
      description: "Clips from text, frames or references",
      href: generatorHref("video"),
      icon: { kind: "glyph", name: "video" },
    })
    if (edit)
      rows.push({
        id: "edit-video",
        title: "Edit video",
        description: "Change footage without reshooting",
        href: generatorHref("video", edit.id),
        icon: { kind: "glyph", name: "video-edit" },
      })
    const motion = firstInTab(models, surface, "motion")
    if (motion)
      rows.push({
        id: "motion-control",
        title: "Motion control",
        description: "Move your character like a reference clip",
        href: generatorHref("video", motion.id),
        icon: { kind: "glyph", name: "motion" },
      })
  }
  rows.push(EFFECTS_ROW)
  return rows
}

export function buildNavMenu(
  surface: NavMenuSurface,
  models: readonly ModelEntry[] = MODELS
): NavMenu {
  return {
    surface,
    features: features(surface, models),
    models: menuModels(surface, models).map(modelRow),
    modelCount: models.filter((model) => model.surface === surface).length,
    allModelsHref: generatorHref(surface),
  }
}

export function buildNavMenus(
  models: readonly ModelEntry[] = MODELS
): NavMenus {
  return {
    image: buildNavMenu("image", models),
    video: buildNavMenu("video", models),
  }
}
