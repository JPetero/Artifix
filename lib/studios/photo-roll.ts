import { enumOr } from "./fields"
import {
  blocked,
  finish,
  makePlane,
  randomSeed,
  type StudioAsset,
  type StudioBuild,
  type StudioRun,
} from "./plane"

/**
 * Photo Roll (decision 13.32): one subject across many scenes in one look.
 * Every scene is its own generation with the same model, style, seed and
 * aspect ratio, so the set reads as one shoot. Three engines: Soul 2.0 Image
 * to Image from a photo, Soul 2.0 from a description, and Z-Image Turbo for
 * quick drafts.
 */

export const ROLL_ENGINES = {
  photo: "soul-2-image-to-image",
  describe: "soul-2",
  draft: "z-image-turbo",
} as const

export type RollEngine = keyof typeof ROLL_ENGINES

export const MAX_ROLL_SCENES = 8

/** Scene packs (our own copy): a click fills the scene list. */
export type ScenePack = { id: string; label: string; scenes: string[] }

export const SCENE_PACKS: readonly ScenePack[] = [
  {
    id: "city-weekend",
    label: "City weekend",
    scenes: [
      "crossing a busy street at golden hour",
      "at a rooftop bar at dusk, city lights behind",
      "browsing a vintage record store",
      "eating noodles at a late-night food stall",
    ],
  },
  {
    id: "beach-days",
    label: "Beach days",
    scenes: [
      "walking along the shoreline at sunset",
      "reading under a striped umbrella",
      "on a wooden pier, wind in the hair",
      "at a beach café with an iced drink",
    ],
  },
  {
    id: "cozy-home",
    label: "Cozy at home",
    scenes: [
      "curled up on a sofa with a book and a blanket",
      "cooking in a sunlit kitchen",
      "by the window on a rainy afternoon",
      "watering plants on a small balcony",
    ],
  },
  {
    id: "road-trip",
    label: "Road trip",
    scenes: [
      "leaning on a vintage car by a desert highway",
      "at a roadside diner booth",
      "at a scenic overlook above a canyon",
      "in a motel parking lot under neon signs",
    ],
  },
]

export type RollForm = {
  engine: RollEngine
  /** Who or what the roll is about (Describe and Draft engines). */
  subject: string
  /** The photo every scene starts from (Photo engine). */
  photo: StudioAsset | null
  scenes: string[]
  aspectRatio: string
  /** Soul 2.0 style (Photo and Describe engines). */
  styleId: string | null
  /** Images per scene: "1" or "4" (Soul engines; Z-Image makes one). */
  perScene: string
  /** One seed for the whole roll keeps the look together. */
  seed: number
}

export function initialRollForm(seed: number = randomSeed()): RollForm {
  return {
    engine: "describe",
    subject: "",
    photo: null,
    scenes: ["", "", ""],
    aspectRatio: "3:4",
    styleId: null,
    perScene: "1",
    seed,
  }
}

/** The form with its aspect ratio kept valid for the engine's model. */
export function withEngine(form: RollForm, engine: RollEngine): RollForm {
  return {
    ...form,
    engine,
    aspectRatio: enumOr(ROLL_ENGINES[engine], "aspectRatio", form.aspectRatio),
  }
}

/** The prompt of one scene. */
export function scenePrompt(form: RollForm, scene: string): string {
  if (form.engine === "photo")
    return `The same person and look as in the reference photo, ${scene}.`
  return `${form.subject.trim()}, ${scene}.`
}

export function buildRoll(form: RollForm): StudioBuild {
  const model = ROLL_ENGINES[form.engine]
  if (form.engine === "photo" && !form.photo)
    return blocked("Add the photo every scene starts from.")
  if (form.engine !== "photo" && !form.subject.trim())
    return blocked("Describe who or what the roll is about.")
  const scenes = form.scenes.map((scene) => scene.trim()).filter(Boolean)
  if (!scenes.length) return blocked("Add at least one scene.")
  if (scenes.length > MAX_ROLL_SCENES)
    return blocked(`Use at most ${MAX_ROLL_SCENES} scenes per roll.`)
  const soul = form.engine !== "draft"
  const runs: StudioRun[] = scenes.map((scene, index) => ({
    label: `Scene ${index + 1}`,
    plane: makePlane({
      model,
      prompt: scenePrompt(form, scene),
      settings: {
        aspectRatio: form.aspectRatio,
        seed: form.seed,
        ...(soul
          ? { batchSize: form.perScene, styleId: form.styleId ?? undefined }
          : {}),
      },
      media: {
        reference: form.engine === "photo" && form.photo ? [form.photo] : [],
      },
    }),
  }))
  return finish(runs)
}
