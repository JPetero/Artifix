import type {
  GeneratorTab,
  MediaKind,
  MediaRole,
  SettingValue,
  Surface,
} from "@/generation/catalog/types"

/**
 * What the browser and the generator pages know about an effect (a row of
 * the `presets` collection, decision 6.14). Plain data, safe to import from
 * client and server code. Read it on the server with
 * `getActivePreset` / `listActivePresets` (lib/presets/read.ts).
 */

/** One input the effect asks for, mapped onto a media role of its model. */
export type PresetInput = {
  role: MediaRole
  kind: MediaKind
  label: string
  required: boolean
  hint?: string
}

/**
 * - `video` / `image`: a real cover in storage;
 * - `placeholder`: our own art under `/effect-covers/`, drawn by
 *   `EffectCover` from the category; it shows the effect's showcase media
 *   (`site_media`, decision 13.34) instead when that exists.
 */
export type PresetCoverKind = "image" | "video" | "placeholder"

export type PresetView = {
  slug: string
  title: string
  description: string
  /** Display label, e.g. "Camera moves". */
  category: string
  /** URL key of the category, e.g. "camera-moves" (`/effects?category=`). */
  categoryKey: string
  surface: Surface
  /** The catalog entry the effect runs on (always installed and public). */
  modelId: string
  modelLabel: string
  /** The generator tab that entry lives in (Create, Edit or Motion control). */
  tab: GeneratorTab
  /** The entry's input mode (`mediaModes` id), when it has modes. */
  inputMode?: string
  /** `{subject}` marks the slot the user fills; see applyPromptTemplate. */
  promptTemplate: string
  /** Placeholder text for the `{subject}` slot. */
  subjectHint?: string
  /** Settings for the model, already valid against the catalog. */
  settings: Record<string, SettingValue>
  inputs: PresetInput[]
  coverUrl: string
  coverKind: PresetCoverKind
  /** Width / height of the effect's output (from its aspect ratio setting). */
  aspect: number
  order: number
  /** "Use effect": the generator with this effect applied. */
  href: string
}

export const PLACEHOLDER_COVER_PREFIX = "/effect-covers/"

const VIDEO_URL = /\.(mp4|webm|mov|m4v)(?:[?#]|$)/i

export function coverKindOf(url: string): PresetCoverKind {
  if (url.startsWith(PLACEHOLDER_COVER_PREFIX)) return "placeholder"
  return VIDEO_URL.test(url) ? "video" : "image"
}

/** "Camera moves" → "camera-moves". */
export function categoryKeyOf(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** The generator URL that applies an effect (brief §9: `?preset=<slug>`). */
export function presetHref(surface: Surface, slug: string): string {
  return `/${surface}?preset=${encodeURIComponent(slug)}`
}

/** Parses "16:9" style values; 1 when unknown. */
export function aspectOf(settings: Record<string, unknown>): number {
  const raw = settings.aspectRatio ?? settings.aspect_ratio
  if (typeof raw !== "string") return 1
  const [w, h] = raw.split(/[:x/]/).map(Number)
  return w && h ? w / h : 1
}
