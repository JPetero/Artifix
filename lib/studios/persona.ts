import { enumDefault } from "./fields"
import {
  blocked,
  finish,
  makePlane,
  type StudioAsset,
  type StudioBuild,
  type StudioRun,
} from "./plane"

/**
 * Persona Builder (decision 13.32): design an original character, shoot it in
 * new scenes, then make it move. Step 1 renders a character sheet with AI
 * Influencer; step 2 re-shoots a character image in each scene with Soul 2.0
 * Image to Image; step 3 drives a character image with a motion clip on
 * Kling 3.0 Motion Control.
 */

export const SHEET_MODEL = "ai-influencer"
export const SHOTS_MODEL = "soul-2-image-to-image"
export const MOTION_MODEL = "kling-3-motion-control"

export type SheetForm = {
  characterType: string
  brief: string
  /** Optional identity photo to start from. */
  photo: StudioAsset | null
}

export function initialSheetForm(): SheetForm {
  return {
    characterType: enumDefault(SHEET_MODEL, "characterType"),
    brief: "",
    photo: null,
  }
}

export function buildSheet(form: SheetForm): StudioBuild {
  return finish([
    {
      label: "Character sheet",
      plane: makePlane({
        model: SHEET_MODEL,
        prompt: form.brief,
        settings: { characterType: form.characterType },
        media: { reference: form.photo ? [form.photo] : [] },
      }),
    },
  ])
}

/** Most scenes one press sends (one generation each). */
export const MAX_PERSONA_SCENES = 4

/** Scene ideas (our own copy); each fills an empty scene line. */
export const PERSONA_SCENE_IDEAS: readonly string[] = [
  "Mirror selfie in a sunlit apartment, casual outfit",
  "Walking a busy city street at golden hour, candid",
  "Sitting in a cozy café with a latte, soft window light",
  "On stage under colorful concert lights",
  "Hiking on a mountain ridge, wide landscape behind",
  "Studio portrait on a plain backdrop, editorial light",
]

export type PersonaShotsForm = {
  /** The character to shoot: a sheet from step 1, or any photo. */
  character: StudioAsset | null
  scenes: string[]
  aspectRatio: string
  batchSize: string
  styleId: string | null
}

export function initialPersonaShotsForm(): PersonaShotsForm {
  return {
    character: null,
    scenes: ["", ""],
    aspectRatio: "3:4",
    batchSize: enumDefault(SHOTS_MODEL, "batchSize"),
    styleId: null,
  }
}

export function buildPersonaShots(form: PersonaShotsForm): StudioBuild {
  if (!form.character)
    return blocked("Pick a character image: a sheet from step 1 or a photo.")
  const scenes = form.scenes.map((scene) => scene.trim()).filter(Boolean)
  if (!scenes.length) return blocked("Describe at least one scene.")
  if (scenes.length > MAX_PERSONA_SCENES)
    return blocked(`Use at most ${MAX_PERSONA_SCENES} scenes per run.`)
  const character = form.character
  const runs: StudioRun[] = scenes.map((scene, index) => ({
    label: `Scene ${index + 1}`,
    plane: makePlane({
      model: SHOTS_MODEL,
      prompt: `The same character as in the reference image. ${scene}`,
      settings: {
        aspectRatio: form.aspectRatio,
        batchSize: form.batchSize,
        styleId: form.styleId ?? undefined,
      },
      media: { reference: [character] },
    }),
  }))
  return finish(runs)
}

export type PersonaMotionForm = {
  /** A full-body image of the character works best. */
  character: StudioAsset | null
  /** The clip whose movement the character copies. */
  motion: StudioAsset | null
  direction: string
  tier: string
  keepOriginalSound: boolean
  characterOrientation: string
}

export function initialPersonaMotionForm(): PersonaMotionForm {
  return {
    character: null,
    motion: null,
    direction: "",
    tier: enumDefault(MOTION_MODEL, "tier"),
    keepOriginalSound: true,
    characterOrientation: enumDefault(MOTION_MODEL, "characterOrientation"),
  }
}

export function buildPersonaMotion(form: PersonaMotionForm): StudioBuild {
  if (!form.character) return blocked("Pick an image of the character.")
  if (!form.motion) return blocked("Add a motion clip to copy.")
  return finish([
    {
      label: "Motion",
      plane: makePlane({
        model: MOTION_MODEL,
        prompt: form.direction,
        settings: {
          tier: form.tier,
          keepOriginalSound: form.keepOriginalSound,
          characterOrientation: form.characterOrientation,
        },
        media: { start: [form.character], source: [form.motion] },
      }),
    },
  ])
}
