import { z } from "zod"

/**
 * The movie creator's scene plan (decision 13.43): a list of scenes, each a
 * shot prompt, a duration inside the shot model's documented range, camera
 * notes and one narration line. OpenAI writes it when configured (zod
 * validated, durations snapped into range); otherwise the heuristic splits
 * the logline into N equal scenes. Pure, so it is tested without a key.
 */

export const MAX_SCENES = 240
export const MAX_PROMPT = 1500
export const MAX_NARRATION = 600
export const MAX_CAMERA = 300
/** Scene length the plan aims for, inside the model's range. */
export const PREFERRED_SCENE_SECONDS = 8

export type Scene = {
  id: string
  prompt: string
  duration: number
  camera: string
  narration: string
}

/** A model's documented duration: a range with a step, or fixed values. */
export type DurationRange = {
  min: number
  max: number
  step: number
  /** Allowed values when the API takes an enum (Kling's 5 | 10). */
  values?: number[]
  /** The model has no duration setting; its clips run about `min` seconds. */
  fixed?: boolean
}

export function snapDuration(range: DurationRange, value: number): number {
  const v = Number.isFinite(value) ? value : range.min
  if (range.values?.length)
    return range.values.reduce((best, x) =>
      Math.abs(x - v) < Math.abs(best - v) ? x : best
    )
  const clamped = Math.min(range.max, Math.max(range.min, v))
  const step = range.step > 0 ? range.step : 1
  const snapped = range.min + Math.round((clamped - range.min) / step) * step
  return Math.round(Math.min(range.max, snapped) * 100) / 100
}

/** How many scenes a target length needs at the preferred scene length. */
export function sceneCount(
  targetSeconds: number,
  range: DurationRange
): number {
  const per = snapDuration(range, PREFERRED_SCENE_SECONDS)
  return Math.max(
    1,
    Math.min(MAX_SCENES, Math.round(Math.max(1, targetSeconds) / per))
  )
}

const sceneSchema = z.object({
  prompt: z.string().trim().min(1).max(MAX_PROMPT),
  duration: z.number().finite().positive(),
  camera: z.string().trim().max(MAX_CAMERA),
  narration: z.string().trim().max(MAX_NARRATION),
})

const planSchema = z.object({
  scenes: z.array(sceneSchema).min(1).max(MAX_SCENES),
})

/** The Responses API json_schema (strict: every key required). */
export const PLAN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["prompt", "duration", "camera", "narration"],
        properties: {
          prompt: { type: "string" },
          duration: { type: "number" },
          camera: { type: "string" },
          narration: { type: "string" },
        },
      },
    },
  },
} as const

export type PlanRequest = {
  idea: string
  style: string
  targetSeconds: number
  range: DurationRange
  narration: boolean
}

export function planInstructions(request: PlanRequest): string {
  const { range } = request
  const durations = range.values?.length
    ? `one of ${range.values.join(", ")} seconds`
    : `${range.min}-${range.max} seconds`
  return [
    "You are a film director planning a short, safe-for-work AI-generated movie shot by shot.",
    `Write about ${sceneCount(request.targetSeconds, range)} scenes whose durations add up to about ${Math.round(request.targetSeconds)} seconds; each duration is ${durations}.`,
    "prompt: a self-contained text-to-video prompt (subject, action, setting, lighting, style), repeating the main character's look in every scene so shots stay consistent; no real people, public figures, minors, gore or sexual content.",
    "camera: short camera notes (shot size, movement, lens).",
    request.narration
      ? "narration: one spoken line for the scene, short enough to read in its duration (about 2.5 words per second)."
      : 'narration: "".',
  ].join(" ")
}

export function planInput(request: PlanRequest): string {
  return [
    `Idea: ${request.idea.trim()}`,
    request.style.trim() ? `Style: ${request.style.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n")
}

const sceneId = (index: number) => `s${String(index + 1).padStart(3, "0")}`

/** Assigns ids and snaps durations; ids are stable per position. */
export function withIds(
  scenes: Omit<Scene, "id">[],
  range: DurationRange
): Scene[] {
  return scenes.map((scene, index) => ({
    id: sceneId(index),
    prompt: scene.prompt.trim(),
    duration: snapDuration(range, scene.duration),
    camera: scene.camera.trim(),
    narration: scene.narration.trim(),
  }))
}

/** The LLM's JSON, validated; null when it does not fit (the caller falls back). */
export function validatePlan(
  raw: unknown,
  range: DurationRange,
  narration: boolean
): Scene[] | null {
  const parsed = planSchema.safeParse(raw)
  if (!parsed.success) return null
  return withIds(
    parsed.data.scenes.map((s) => ({
      ...s,
      narration: narration ? s.narration : "",
    })),
    range
  )
}

/** Edited scenes from the UI: the same rules, ids reassigned in the new order. */
export function parseEditedScenes(
  raw: unknown,
  range: DurationRange
): Scene[] | null {
  const parsed = planSchema.safeParse({ scenes: raw })
  return parsed.success ? withIds(parsed.data.scenes, range) : null
}

const BEATS = [
  "Opening",
  "Rising action",
  "Turning point",
  "Climax",
  "Resolution",
]

/** No OpenAI key: the logline split into N equal scenes. */
export function heuristicPlan(request: PlanRequest): Scene[] {
  const { range } = request
  const count = sceneCount(request.targetSeconds, range)
  const duration = snapDuration(range, request.targetSeconds / count)
  const parts = request.idea
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const sentences = parts.length ? parts : [request.idea.trim() || "A story"]
  const style = request.style.trim()
  const scenes = Array.from({ length: count }, (_, index) => {
    const part = Math.floor((index * sentences.length) / count)
    const beat = BEATS[Math.floor((index * BEATS.length) / count)]!
    const text = sentences[part]!.replace(/[.!?;]+$/, "")
    const firstOfPart =
      index === 0 ||
      Math.floor(((index - 1) * sentences.length) / count) !== part
    return {
      prompt: [
        `${beat}, scene ${index + 1} of ${count}: ${text}.`,
        style ? `${style}.` : "",
        "Cinematic, consistent characters and setting.",
      ]
        .filter(Boolean)
        .join(" "),
      duration,
      camera:
        index === 0 ? "Wide establishing shot" : "Medium shot, slow push-in",
      narration: request.narration && firstOfPart ? `${text}.` : "",
    }
  })
  return withIds(scenes, range)
}

export const totalSeconds = (scenes: Pick<Scene, "duration">[]) =>
  Math.round(scenes.reduce((sum, s) => sum + s.duration, 0) * 100) / 100
