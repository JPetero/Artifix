import type { GenerationPlane } from "@/generation/catalog"
import {
  CAST_IMAGE_MODEL,
  CAST_VIDEO_MODEL,
  MAX_REFERENCES,
  movePlane,
  shotPlane,
  type CastMember,
} from "@/lib/cast/model"
import { getStyle, withStyle, type StylePack } from "@/lib/cast/styles"
import { makePlane, type StudioAsset } from "@/lib/studios/plane"

import { isFilmPlatform, type FilmPlatform } from "./platforms"

import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_CLIP_EDIT,
  isPlayable,
  parseAudioMix,
  parseClipEdit,
  parseTexts,
  type AudioMix,
  type Grade,
  parseGrade,
  parseLogo,
  type Logo,
  parsePips,
  type PipItem,
  type ClipEdit,
  type TextOverlay,
} from "./timeline"

import {
  CLIP_PROMPT_MAX,
  FILM_ASPECTS,
  MAX_CLIP_PRODUCTS,
  MAX_CLIPS,
  MAX_DURATION,
  MIN_DURATION,
  MUSIC_MAX_SECONDS,
  MUSIC_MIN_SECONDS,
  MUSIC_PROMPT_MAX,
  NARRATION_MAX,
  TITLE_MAX,
  type FilmAspect,
} from "./limits"

/**
 * Video Studio films (decision 13.79): a film is an ordered list of clips.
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
  MUSIC_PROMPT_MAX,
  NARRATION_MAX,
  TITLE_MAX,
  type FilmAspect,
} from "./limits"

export type FilmClip = ClipEdit & {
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
  /** A line the narrator reads over this clip (decision 13.80). */
  narration: string
  narrationUrl: string | null
}

export type FilmInput = {
  title: string
  aspect: FilmAspect
  /** The film's style pack (decision 13.80), applied to every frame. */
  styleId: string | null
  /** The narrator's voice (an ElevenLabs voice id). */
  voiceId: string | null
  /** What the film's music sounds like, and the made track. */
  musicPrompt: string
  musicUrl: string | null
  /** The text track and the audio mix (decision 13.93). */
  texts: TextOverlay[]
  audio: AudioMix
  /** The film's colour grade (decision 13.97). */
  grade: Grade
  /** The app a 9:16 film is made for: captions keep clear of its UI (13.98). */
  platform: FilmPlatform | null
  /** A brand logo on every frame (13.129); absent or null when none. */
  logo?: Logo | null
  /** Picture-in-picture items over the film (13.134). */
  pip?: PipItem[]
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

/** An ElevenLabs voice id: letters and digits only. */
function voiceId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9]{8,40}$/.test(value)
    ? value
    : null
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
    narration: "",
    narrationUrl: null,
    ...DEFAULT_CLIP_EDIT,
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
    const narration =
      typeof raw.narration === "string" ? raw.narration.trim() : ""
    if (narration.length > NARRATION_MAX)
      return {
        ok: false,
        error: `Keep each narration under ${NARRATION_MAX} characters.`,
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
      narration,
      narrationUrl: urlOrNull(raw.narrationUrl),
      ...parseClipEdit(raw),
    })
  }
  const musicPrompt =
    typeof data.musicPrompt === "string" ? data.musicPrompt.trim() : ""
  if (musicPrompt.length > MUSIC_PROMPT_MAX)
    return {
      ok: false,
      error: `Keep the music brief under ${MUSIC_PROMPT_MAX} characters.`,
    }
  const texts = parseTexts(data.texts)
  if (!texts.ok) return texts
  return {
    ok: true,
    value: {
      title: title.value,
      aspect: data.aspect,
      styleId:
        typeof data.styleId === "string"
          ? (getStyle(data.styleId)?.id ?? null)
          : null,
      voiceId: voiceId(data.voiceId),
      musicPrompt,
      musicUrl: urlOrNull(data.musicUrl),
      texts: texts.value,
      grade: parseGrade(data.grade),
      platform:
        data.aspect === "9:16" && isFilmPlatform(data.platform)
          ? data.platform
          : null,
      logo: parseLogo(data.logo),
      pip: parsePips(data.pip),
      audio: isRecord(data.audio)
        ? parseAudioMix(data.audio)
        : { ...DEFAULT_AUDIO_MIX },
      clips,
    },
  }
}

/** The film's length in seconds (finished clips only, or all planned). */
export function filmSeconds(film: FilmInput, finishedOnly = false): number {
  return film.clips
    .filter((clip) => !finishedOnly || isPlayable(clip))
    .reduce((total, clip) => total + clip.duration, 0)
}

/** Clips with a video, in order: what the player plays. */
export function playableClips(film: FilmInput): FilmClip[] {
  return film.clips.filter(isPlayable)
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
  settings: ImageSettings,
  style: StylePack | null = null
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
        style,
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
      prompt: withStyle(
        [
          clip.scene,
          location ? `Setting: ${location.name}.` : "",
          "Photorealistic, cinematic still.",
        ]
          .filter(Boolean)
          .join(" "),
        style
      ),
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

/**
 * A clip's video: its frame animated for its duration, with the film's
 * style as camera, look and mood direction (decision 13.85).
 */
export function clipPlane(
  clip: FilmClip,
  style: StylePack | null = null
): GenerationPlane | { error: string } {
  if (!clip.frameUrl) return { error: "Make this clip's frame first." }
  const motion = withStyle(
    [clip.scene, clip.motion].filter(Boolean).join(" "),
    style,
    "video"
  )
  return movePlane(
    { id: `${clip.id}:start`, url: clip.frameUrl, kind: "image" },
    motion,
    { duration: clip.duration }
  )
}

export const FILM_MODELS = [
  CAST_IMAGE_MODEL,
  CAST_VIDEO_MODEL,
  "elevenlabs-tts",
  "elevenlabs-music",
] as const

// the "Make the whole film" flow (decision 13.80) ----------------------------

export type FlowStep = { index: number; kind: "frame" | "video" }

/**
 * The next thing the film flow makes: the first clip without a frame or
 * without a video, frame first, in film order (a frame may continue from
 * the previous clip's, so order matters). Null when every clip is done.
 */
export function nextFlowStep(film: Pick<FilmInput, "clips">): FlowStep | null {
  for (const [index, clip] of film.clips.entries()) {
    if (!clip.frameUrl) return { index, kind: "frame" }
    if (!clip.videoUrl && !clip.still) return { index, kind: "video" }
  }
  return null
}

/** How many generations the flow still has to run. */
export function flowStepsLeft(film: Pick<FilmInput, "clips">): number {
  return film.clips.reduce(
    (total, clip) =>
      total + (clip.frameUrl ? 0 : 1) + (clip.videoUrl || clip.still ? 0 : 1),
    0
  )
}

// audio (decision 13.80) -----------------------------------------------------

export const NARRATION_MODEL = "elevenlabs-tts"
export const MUSIC_MODEL = "elevenlabs-music"

/** A clip's narration, read in the film's voice. */
export function narrationPlane(
  clip: FilmClip,
  voice: string | null
): GenerationPlane | { error: string } {
  if (!clip.narration) return { error: "Write the line to read." }
  if (!voice) return { error: "Pick the narrator's voice above." }
  return makePlane({
    model: NARRATION_MODEL,
    prompt: clip.narration,
    settings: { voiceId: voice },
  })
}

/** Instrumental music as long as the film's planned clips (3–300 s). */
export function musicPlane(
  film: FilmInput
): GenerationPlane | { error: string } {
  if (!film.musicPrompt) return { error: "Describe the music." }
  const seconds = Math.min(
    MUSIC_MAX_SECONDS,
    Math.max(MUSIC_MIN_SECONDS, filmSeconds(film) || 30)
  )
  return makePlane({
    model: MUSIC_MODEL,
    prompt: film.musicPrompt,
    settings: { duration: seconds, instrumental: true },
  })
}

/**
 * "Fill a gap" (decision 13.102, Phase D of docs/specs/video-editor.md): a
 * new clip between two, the shot that links them. It keeps the Cast of the
 * clip before (or after), continues from the clip before, and is short;
 * "Make the whole film" then makes its frame and video like any other.
 */
export function bridgeClip(
  id: string,
  before: FilmClip,
  after: FilmClip
): FilmClip {
  const link = (text: string) => text.trim().replace(/[.!?]+$/, "")
  const scene = [
    "The shot that links two moments.",
    before.scene ? `Just before: ${link(before.scene)}.` : "",
    after.scene ? `Just after: ${link(after.scene)}.` : "",
    "Show what happens in between.",
  ]
    .filter(Boolean)
    .join(" ")
  const characterId = before.characterId ?? after.characterId
  return {
    ...emptyClip(id, before),
    scene: scene.slice(0, CLIP_PROMPT_MAX),
    motion: "A smooth camera move that carries one shot into the next",
    duration: MIN_DURATION,
    characterId,
    lookId: before.characterId ? before.lookId : after.lookId,
    locationId: before.locationId ?? after.locationId,
    productIds: [...new Set([...before.productIds, ...after.productIds])].slice(
      0,
      MAX_CLIP_PRODUCTS
    ),
    continueFromPrevious: true,
  }
}

/** The clips with a bridge after `index`; unchanged at the clip limit. */
export function insertBridge(
  clips: readonly FilmClip[],
  index: number,
  id: string
): FilmClip[] {
  const before = clips[index]
  const after = clips[index + 1]
  if (!before || !after || clips.length >= MAX_CLIPS) return [...clips]
  return [
    ...clips.slice(0, index + 1),
    bridgeClip(id, before, after),
    ...clips.slice(index + 1),
  ]
}

/**
 * A film's card on the films page (decision 13.136): its first frame as
 * the picture, how many clips are made (a video, or a still with motion)
 * out of how many, and its planned length.
 */
export function filmSummary(film: FilmInput): {
  thumb: string | null
  made: number
  total: number
  seconds: number
} {
  return {
    thumb: film.clips.find((clip) => clip.frameUrl)?.frameUrl ?? null,
    made: film.clips.filter(isPlayable).length,
    total: film.clips.length,
    seconds: Math.round(filmSeconds(film)),
  }
}
