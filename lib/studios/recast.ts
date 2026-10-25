import { getModel } from "@/generation/catalog"

import { enumDefault } from "./fields"
import {
  blocked,
  finish,
  makePlane,
  type StudioAsset,
  type StudioBuild,
} from "./plane"

/**
 * Recast (decision 13.32): remake a video edit with your own cast. Three
 * modes run on Genjutsu (recast the motion with your characters, swap one
 * element, restyle with a platform style preset); a fourth moves one
 * character image like a reference clip on Kling 3.0 Motion Control.
 */

export const RECAST_MODEL = "genjutsu"
export const MOVE_MODEL = "kling-3-motion-control"

export type RecastMode = "motion-transfer" | "object-swap" | "restyle" | "move"

export type RecastModeInfo = {
  id: RecastMode
  label: string
  description: string
  /** What the source clip is, in this mode. */
  sourceLabel: string
  castLabel: string
  castHint: string
  instructionsHint: string
}

export const RECAST_MODES: readonly RecastModeInfo[] = [
  {
    id: "motion-transfer",
    label: "Recast the motion",
    description:
      "Keep the edit's movement and timing, replace who and where with your own characters, places and products.",
    sourceLabel: "The edit to remake",
    castLabel: "Your cast",
    castHint: "Characters, locations or products to put in the edit",
    instructionsHint:
      "Optional: who plays whom, e.g. “the woman in image 1 replaces the dancer”",
  },
  {
    id: "object-swap",
    label: "Swap one element",
    description:
      "Replace one thing in the clip, a product, an outfit or a face, and leave everything else untouched.",
    sourceLabel: "The clip to change",
    castLabel: "Replacement",
    castHint: "What goes in instead",
    instructionsHint: "Optional: what to replace, e.g. “swap the soda can”",
  },
  {
    id: "restyle",
    label: "Restyle",
    description:
      "Re-render the whole clip in a style preset, optionally guided by your own images.",
    sourceLabel: "The clip to restyle",
    castLabel: "Style references",
    castHint: "Optional images that guide the look",
    instructionsHint: "Optional: extra direction for the style",
  },
  {
    id: "move",
    label: "Move a character",
    description:
      "Animate one character image so it performs the movement of a reference clip.",
    sourceLabel: "The motion to copy",
    castLabel: "Your character",
    castHint: "One clear, full-body image works best",
    instructionsHint: "Optional: extra direction for the scene",
  },
]

export type RecastForm = {
  mode: RecastMode
  /** The reference video (every mode). */
  source: StudioAsset | null
  /** Images: the cast (Genjutsu modes) or the one character (Move). */
  cast: StudioAsset[]
  instructions: string
  resolution: string
  /** Restyle: a Genjutsu style preset id. */
  presetId: string | null
  /** Move: Kling Motion Control settings. */
  tier: string
  keepOriginalSound: boolean
  characterOrientation: string
}

export function initialRecastForm(): RecastForm {
  return {
    mode: "motion-transfer",
    source: null,
    cast: [],
    instructions: "",
    resolution: enumDefault(RECAST_MODEL, "resolution"),
    presetId: null,
    tier: enumDefault(MOVE_MODEL, "tier"),
    keepOriginalSound: true,
    characterOrientation: enumDefault(MOVE_MODEL, "characterOrientation"),
  }
}

/** How many images a mode takes (the catalog's documented caps). */
export function castLimit(mode: RecastMode): number {
  if (mode === "move") return 1
  const found = getModel(RECAST_MODEL).mediaModes?.find(
    (entry) => entry.id === mode
  )
  return found?.roles.reference ?? 0
}

/** The model a mode runs on. */
export function recastModel(mode: RecastMode): string {
  return mode === "move" ? MOVE_MODEL : RECAST_MODEL
}

export function buildRecast(form: RecastForm): StudioBuild {
  if (!form.source) return blocked("Add the reference video.")
  const cast = form.cast.slice(0, castLimit(form.mode))
  if (form.mode === "move") {
    if (!cast.length) return blocked("Add an image of your character.")
    return finish([
      {
        label: "Moved character",
        plane: makePlane({
          model: MOVE_MODEL,
          prompt: form.instructions,
          settings: {
            tier: form.tier,
            keepOriginalSound: form.keepOriginalSound,
            characterOrientation: form.characterOrientation,
          },
          media: { start: cast, source: [form.source] },
        }),
      },
    ])
  }
  if (form.mode !== "restyle" && !cast.length)
    return blocked(
      form.mode === "motion-transfer"
        ? "Add at least one image of your cast."
        : "Add an image of the replacement."
    )
  if (form.mode === "restyle" && !form.presetId)
    return blocked("Pick a style preset.")
  const info = RECAST_MODES.find((mode) => mode.id === form.mode)!
  return finish([
    {
      label: info.label,
      plane: makePlane({
        model: RECAST_MODEL,
        inputMode: form.mode,
        prompt: form.instructions,
        settings: {
          resolution: form.resolution,
          ...(form.mode === "restyle" && form.presetId
            ? { presetId: form.presetId }
            : {}),
        },
        media: { source: [form.source], reference: cast },
      }),
    },
  ])
}
