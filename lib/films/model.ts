import type { GenerationPlane } from "@/generation/catalog"
import {
  CAST_IMAGE_MODEL,
  CAST_VIDEO_MODEL,
  MAX_REFERENCES,
  movePlane,
  shotPlane,
  type CastMember,
} from "@/lib/cast/model"
import { makePlane, type StudioAsset } from "@/lib/studios/plane"

import {
  CLIP_PROMPT_MAX,
  FILM_ASPECTS,
  MAX_CLIP_PRODUCTS,
  MAX_CLIPS,
  MAX_DURATION,
  MIN_DURATION,
  TITLE_MAX,
  type FilmAspect,
} from "./limits"

/**
 * Video Studio films (decision 13.76): a film is an ordered list of clips.
 * Each clip is two ordinary generations: a frame (an image shot with the
 * user's Cast as references, optionally continuing from the previous clip's
 * frame) and the clip itself (that frame animated). Playback joins the clips
 * in order in the browser. Pure rules and builders: safe in client
 * components, server code and tests.
 */

export {
  CLIP_PROMPT_MAX,
  FILM_ASPECTS,
  MAX_CLIP_PRODUCTS,
  MAX_CLIPS,
  MAX_DURATION,
  MAX_FILMS_PER_USER,
  MIN_DURATION,
  TITLE_MAX,
  type FilmAspect,
} from "./limits"

export type FilmClip = {
  id: string
  /** What happens in the clip (the frame's scene and the motion). */
  scene: string
  /** How the camera and people move; empty = a gentle default. */
  motion: string
  duration: number
  characterId: string | null
  lookId: string | null
  locationId: string | null
  productIds: string[]
  /** Start this clip's frame from the previous clip's frame. */
  continueFromPrevious: boolean
  frameUrl: string | null
  videoUrl: string | null
}

export type FilmInput = {
  title: string
  aspect: FilmAspect
  clips: FilmClip[]
}

export type Film = FilmInput & { id: string; updatedAt: number }

type Check<T> = { ok: true; value: T } | { ok: false; error: string }

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function uuidOrNull(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null
}

function urlOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

export function isFilmAspect(value: unknown): value is FilmAspect {
  return (FILM_ASPECTS as readonly unknown[]).includes(value)
}

export function validateTitle(value: unknown): Check<string> {
  const title =
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : ""
  if (!title) return { ok: false, error: "Give the film a title." }
  if (title.length > TITLE_MAX)
    return { ok: false, error: `Keep the title under ${TITLE_MAX} characters.` }
  return { ok: true, value: title }
}

/** A new, empty clip. */
export function emptyClip(id: string, previous?: FilmClip): FilmClip {
  return {
    id,
    scene: "",
    motion: "",
    duration: 5,
    characterId: previous?.characterId ?? null,
    lookId: previous?.lookId ?? null,
    locationId: previous?.locationId ?? null,
    productIds: [],
    continueFromPrevious: Boolean(previous),
    frameUrl: null,
    videoUrl: null,
  }
}

/**
 * Checks the editor's whole film. Ids that are not UUIDs become null
 * (pickers are re-checked against the user's Cast on the server); the
 * frame and clip URLs' ownership is the server's check.
 */
export function validateFilm(data: unknown): Check<FilmInput> {
  if (!isRecord(data)) return { ok: false, error: "Nothing to save." }
  const title = validateTitle(data.title)
  if (!title.ok) return title
  if (!isFilmAspect(data.aspect))
    return { ok: false, error: "Pick an aspect ratio." }
  if (!Array.isArray(data.clips))
    return { ok: false, error: "Clips are invalid." }
  if (data.clips.length > MAX_CLIPS)
    return { ok: false, error: `A film holds up to ${MAX_CLIPS} clips.` }
  const ids = new Set<string>()
  const clips: FilmClip[] = []
  for (const raw of data.clips as unknown[]) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !UUID.test(raw.id))
      return { ok: false, error: "Clips are invalid." }
    if (ids.has(raw.id)) return { ok: false, error: "Clips are invalid." }
    ids.add(raw.id)
    const scene = typeof raw.scene === "string" ? raw.scene.trim() : ""
    const motion = typeof raw.motion === "string" ? raw.motion.trim() : ""
    if (scene.length > CLIP_PROMPT_MAX || motion.length > CLIP_PROMPT_MAX)
      return {
        ok: false,
        error: `Keep each scene and motion under ${CLIP_PROMPT_MAX} characters.`,
      }
    const duration =
      typeof raw.duration === "number" && Number.isInteger(raw.duration)
        ? Math.min(MAX_DURATION, Math.max(MIN_DURATION, raw.duration))
        : 5
    const products = Array.isArray(raw.productIds)
      ? [...new Set(raw.productIds.map(uuidOrNull).filter(Boolean))]
      : []
    if (products.length > MAX_CLIP_PRODUCTS)
      return {
        ok: false,
        error: `Pick up to ${MAX_CLIP_PRODUCTS} products per clip.`,
      }
    const characterId = uuidOrNull(raw.characterId)
    clips.push({
      id: raw.id,
      scene,
      motion,
      duration,
      characterId,
      lookId: characterId ? uuidOrNull(raw.lookId) : null,
      locationId: uuidOrNull(raw.locationId),
      productIds: products as string[],
      continueFromPrevious:
        clips.length > 0 && raw.continueFromPrevious === true,
      frameUrl: urlOrNull(raw.frameUrl),
      videoUrl: urlOrNull(raw.videoUrl),
    })
  }
  return {
    ok: true,
    value: { title: title.value, aspect: data.aspect, clips },
  }
}

/** The film's length in seconds (finished clips only, or all planned). */
export function filmSeconds(film: FilmInput, finishedOnly = false): number {
  return film.clips
    .filter((clip) => !finishedOnly || clip.videoUrl)
    .reduce((total, clip) => total + clip.duration, 0)
}

/** Clips with a video, in order: what the player plays. */
export function playableClips(film: FilmInput): FilmClip[] {
  return film.clips.filter((clip) => clip.videoUrl)
}

// planes --------------------------------------------------------------------

export type ImageSettings = { aspectRatio: string; imageSize: string }

function frameAsset(url: string, clipId: string): StudioAsset {
  return {
    id: `${clipId}:frame:${url}`,
    url,
    kind: "image",
    name: "Previous frame",
  }
}

const CONTINUE =
  "Continue directly from the last reference image: same place, light and people, a moment later."

/**
 * A clip's frame. With a character it is a Cast shot (look, location and
 * products as references); without one, a plain scene on the same model
 * with the location and products. Continuing adds the previous clip's frame
 * as the first reference, within the model's ten.
 */
export function framePlane(
  clip: FilmClip,
  cast: readonly CastMember[],
  previous: FilmClip | null,
  settings: ImageSettings
): GenerationPlane | { error: string } {
  if (!clip.scene) return { error: "Describe what happens in this clip." }
  const byId = new Map(cast.map((member) => [member.id, member]))
  const character = clip.characterId ? byId.get(clip.characterId) : undefined
  const location = clip.locationId ? (byId.get(clip.locationId) ?? null) : null
  const products = clip.productIds
    .map((id) => byId.get(id))
    .filter((member): member is CastMember => member?.kind === "product")
  const continueFrom =
    clip.continueFromPrevious && previous?.frameUrl ? previous.frameUrl : null

  let plane: GenerationPlane
  if (character && character.kind === "character") {
    if (
      !character.images.length &&
      !character.looks.some((look) => look.images.length)
    )
      return {
        error: `${character.name} has no images yet. Generate a portrait on the Cast page.`,
      }
    const look = character.looks.find((l) => l.id === clip.lookId) ?? null
    plane = shotPlane(
      {
        character,
        look,
        location: location?.kind === "location" ? location : null,
        products,
        scene: clip.scene,
      },
      settings
    )
  } else {
    const references = [
      ...(location?.kind === "location" ? location.images.slice(0, 2) : []),
      ...products.flatMap((product) => product.images.slice(0, 1)),
    ].map((image, index) => ({
      id: `${clip.id}:${index}:${image.url}`,
      url: image.url,
      kind: "image" as const,
    }))
    plane = makePlane({
      model: CAST_IMAGE_MODEL,
      prompt: [
        clip.scene,
        location ? `Setting: ${location.name}.` : "",
        "Photorealistic, cinematic still.",
      ]
        .filter(Boolean)
        .join(" "),
      settings,
      media: { reference: references },
    })
  }
  if (!continueFrom) return plane
  const references = [
    frameAsset(continueFrom, clip.id),
    ...(plane.media.reference ?? []).map((item) => ({
      id: item.id,
      url: item.url,
      kind: "image" as const,
    })),
  ].slice(0, MAX_REFERENCES)
  return makePlane({
    model: plane.model,
    prompt: `${plane.prompt.text} ${CONTINUE}`,
    settings: plane.settings,
    media: { reference: references },
  })
}

/** A clip's video: its frame animated for its duration. */
export function clipPlane(clip: FilmClip): GenerationPlane | { error: string } {
  if (!clip.frameUrl) return { error: "Make this clip's frame first." }
  const motion = [clip.scene, clip.motion].filter(Boolean).join(" ")
  return movePlane(
    { id: `${clip.id}:start`, url: clip.frameUrl, kind: "image" },
    motion,
    { duration: clip.duration }
  )
}

export const FILM_MODELS = [CAST_IMAGE_MODEL, CAST_VIDEO_MODEL] as const
