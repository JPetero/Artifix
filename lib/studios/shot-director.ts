import {
  encodeShots,
  shotsDuration,
  type Shot,
} from "@/generation/catalog/structured"

import { enumDefault, rangeField } from "./fields"
import {
  blocked,
  finish,
  makePlane,
  type StudioAsset,
  type StudioBuild,
} from "./plane"

/**
 * Shot Director (decision 13.32): a guided shot builder. One directed shot
 * runs on Cinema Studio 4.0 with its documented camera, lens, aperture,
 * movement, lighting, palette, genre, era and pacing fields; a sequence of
 * up to six shots runs on Kling 3.0 with Multi-shot on.
 */

export const SHOT_MODEL = "cinema-studio-4"
export const SEQUENCE_MODEL = "kling-3"

export const CAMERA_KEYS = [
  "cameraModel",
  "cameraLens",
  "cameraAperture",
  "cameraMovement",
] as const
export const LOOK_KEYS = [
  "light",
  "colorPalette",
  "genre",
  "era",
  "pacing",
] as const
export type DirectionKey =
  (typeof CAMERA_KEYS)[number] | (typeof LOOK_KEYS)[number]
export type Direction = Partial<Record<DirectionKey, string>>

export type ShotForm = {
  scene: string
  /** Unset keys are "Auto": the model's director chooses. */
  direction: Direction
  aspectRatio: string
  duration: number
  resolution: string
  audio: boolean
  /** Characters, locations or props to keep (images). */
  references: StudioAsset[]
}

/** Starting points that fill the camera and look in one click (our own). */
export type ShotRecipe = {
  id: string
  label: string
  description: string
  direction: Direction
}

export const SHOT_RECIPES: readonly ShotRecipe[] = [
  {
    id: "night-interrogation",
    label: "Night interrogation",
    description: "Film grain, one practical lamp, a slow push in",
    direction: {
      cameraModel: "35mm-film",
      cameraLens: "vintage-anamorphic",
      cameraAperture: "f14-wide-open",
      cameraMovement: "slow-zoom-in",
      light: "practicals",
      genre: "noir",
      era: "1960s",
      pacing: "calm",
    },
  },
  {
    id: "desert-pursuit",
    label: "Desert pursuit",
    description: "Wide anamorphic chase with a tracking camera",
    direction: {
      cameraModel: "modern",
      cameraLens: "anamorphic",
      cameraAperture: "f4-moderate",
      cameraMovement: "tracking",
      light: "contre-jour",
      colorPalette: "amber-wasteland",
      genre: "action",
      pacing: "dynamic",
    },
  },
  {
    id: "home-movie",
    label: "Home movie",
    description: "A handheld camcorder memory",
    direction: {
      cameraModel: "dv-camcorder",
      cameraMovement: "handheld",
      light: "window",
      genre: "drama",
      era: "2000s",
      pacing: "single-shot",
    },
  },
  {
    id: "grand-reveal",
    label: "Grand reveal",
    description: "A crane rises over a deep-focus vista",
    direction: {
      cameraModel: "modern",
      cameraLens: "clean-sharp",
      cameraAperture: "f11-deep-focus",
      cameraMovement: "crane-up",
      light: "silhouette",
      genre: "epic",
      pacing: "calm",
    },
  },
  {
    id: "summer-reel",
    label: "Summer reel",
    description: "Warm 8mm footage with a gentle pan",
    direction: {
      cameraModel: "8mm-film",
      cameraLens: "warm-vintage",
      cameraMovement: "pan-right",
      light: "soft-cross",
      colorPalette: "runaway-summer",
      era: "1980s",
      pacing: "calm",
    },
  },
]

export function initialShotForm(): ShotForm {
  return {
    scene: "",
    direction: {},
    aspectRatio: enumDefault(SHOT_MODEL, "aspectRatio"),
    duration: rangeField(SHOT_MODEL, "duration").default,
    resolution: enumDefault(SHOT_MODEL, "resolution"),
    audio: true,
    references: [],
  }
}

export function buildShot(form: ShotForm): StudioBuild {
  if (!form.scene.trim()) return blocked("Describe the scene first.")
  const references = form.references.filter((asset) => asset.kind === "image")
  return finish([
    {
      label: "Directed shot",
      plane: makePlane({
        model: SHOT_MODEL,
        // The References mode is the API's reference-to-video: images keep
        // characters and places consistent.
        inputMode: references.length ? "references" : "text",
        prompt: form.scene,
        settings: {
          aspectRatio: form.aspectRatio,
          duration: form.duration,
          resolution: form.resolution,
          generateAudio: form.audio,
          ...form.direction,
        },
        media: { reference: references },
      }),
    },
  ])
}

export type SequenceForm = {
  /** The whole sequence in one line (Kling always needs a top-level prompt). */
  summary: string
  shots: Shot[]
  tier: string
  aspectRatio: string
  sound: boolean
  /** Optional first frame (image to video). */
  startFrame: StudioAsset | null
}

export function initialSequenceForm(): SequenceForm {
  return {
    summary: "",
    shots: [
      { prompt: "", duration: 3 },
      { prompt: "", duration: 3 },
    ],
    tier: enumDefault(SEQUENCE_MODEL, "tier"),
    aspectRatio: enumDefault(SEQUENCE_MODEL, "aspectRatio"),
    sound: true,
    startFrame: null,
  }
}

/** The top-level prompt: the summary, else the shots in order. */
export function sequencePrompt(form: SequenceForm): string {
  const summary = form.summary.trim()
  if (summary) return summary
  return form.shots
    .map((shot) => shot.prompt.trim())
    .filter(Boolean)
    .join(" Then ")
    .slice(0, 2500)
}

export function buildSequence(form: SequenceForm): StudioBuild {
  const shots = form.shots.map((shot) => ({
    prompt: shot.prompt.trim(),
    duration: shot.duration,
  }))
  if (!shots.length) return blocked("Add at least one shot.")
  const blank = shots.findIndex((shot) => !shot.prompt)
  if (blank >= 0) return blocked(`Shot ${blank + 1}: describe the shot.`)
  const range = rangeField(SEQUENCE_MODEL, "duration")
  const total = shotsDuration(shots)
  const start = form.startFrame ? [form.startFrame] : []
  return finish([
    {
      label: `${shots.length}-shot sequence`,
      plane: makePlane({
        model: SEQUENCE_MODEL,
        prompt: sequencePrompt(form),
        settings: {
          tier: form.tier,
          // Text to video only: a start frame sets the frame's shape.
          ...(start.length ? {} : { aspectRatio: form.aspectRatio }),
          // Kling bills the sum of the shots; the top-level value stays in range.
          duration: Math.min(range.max, Math.max(range.min, total)),
          sound: form.sound,
          multiShots: true,
          multiPrompt: encodeShots(shots),
        },
        media: { start },
      }),
    },
  ])
}
