import type { FilmAspect } from "./limits"
import type { FilmClip, FilmInput } from "./model"
import {
  DEFAULT_CLIP_EDIT,
  type StillMotion,
  type TextOverlay,
  type Transition,
} from "./timeline"

/**
 * Film templates (decision 13.96, Phase F of docs/specs/video-editor.md):
 * ready-made story structures that fill an empty film's clips, captions,
 * style and music brief in one click. Scenes name {character}, {product}
 * and {place}; the user's Cast picks fill them (and the clips' Cast slots),
 * or neutral words stand in. Our own copy. Pure data and functions.
 */

type TemplateClip = {
  scene: string
  motion: string
  duration: number
  transition?: Transition
  still?: StillMotion
  narration?: string
}

type TemplateText = Omit<TextOverlay, "id">

export type FilmTemplate = {
  id: string
  name: string
  description: string
  aspect: FilmAspect
  styleId: string | null
  musicPrompt: string
  needs: { character: boolean; product: boolean; place: boolean }
  clips: TemplateClip[]
  texts: TemplateText[]
}

export const FILM_TEMPLATES: readonly FilmTemplate[] = [
  {
    id: "product-ad",
    name: "Product ad (15 s)",
    description: "Hook, product close-up, in use, call to action.",
    aspect: "9:16",
    styleId: "product-ad",
    musicPrompt: "Upbeat modern pop instrumental with a punchy beat",
    needs: { character: true, product: true, place: false },
    clips: [
      {
        scene:
          "{character} looks straight at the camera, surprised and curious, holding {product}",
        motion: "Quick push-in on the face",
        duration: 3,
        transition: "cut",
      },
      {
        scene:
          "Close-up of {product} on a clean surface, soft reflections, every detail sharp",
        motion: "Slow orbit around the product",
        duration: 4,
        transition: "cut",
      },
      {
        scene: "{character} using {product} and smiling, natural light",
        motion: "Handheld follow, gentle movement",
        duration: 5,
        transition: "fade",
      },
      {
        scene: "{product} centred on a plain background with space for text",
        motion: "Slow zoom in",
        duration: 3,
        still: "zoom-in",
      },
    ],
    texts: [
      {
        text: "You need to see this",
        start: 0,
        end: 2.5,
        position: "top",
        style: "title",
      },
      {
        text: "Get yours today",
        start: 12,
        end: 15,
        position: "center",
        style: "title",
      },
    ],
  },
  {
    id: "day-in-the-life",
    name: "Day in the life",
    description: "Morning to night in five moments.",
    aspect: "9:16",
    styleId: "phone-candid",
    musicPrompt: "Warm lo-fi beat, relaxed and hopeful",
    needs: { character: true, product: false, place: true },
    clips: [
      {
        scene: "{character} waking up, stretching by a sunny window",
        motion: "Slow pan across the room",
        duration: 4,
      },
      {
        scene: "{character} making coffee in a cosy kitchen",
        motion: "Close handheld shot",
        duration: 4,
      },
      {
        scene: "{character} at {place}, busy and focused",
        motion: "Gentle push-in",
        duration: 5,
      },
      {
        scene: "{character} walking outside at golden hour, smiling",
        motion: "Tracking shot beside them",
        duration: 5,
      },
      {
        scene: "{character} relaxing on a sofa at night, soft lamp light",
        motion: "Slow zoom out",
        duration: 4,
        still: "zoom-out",
      },
    ],
    texts: [
      {
        text: "A day with {character}",
        start: 0,
        end: 3,
        position: "top",
        style: "title",
      },
      { text: "7:00", start: 0, end: 3.5, position: "bottom", style: "label" },
      {
        text: "Evening",
        start: 18,
        end: 21.5,
        position: "bottom",
        style: "label",
      },
    ],
  },
  {
    id: "travel-reel",
    name: "Travel reel",
    description: "Arrive, explore, the view, the night.",
    aspect: "9:16",
    styleId: "golden-hour",
    musicPrompt:
      "Cinematic travel instrumental, rising strings and light drums",
    needs: { character: true, product: false, place: true },
    clips: [
      {
        scene: "{character} arriving at {place}, looking around in awe",
        motion: "Wide shot slowly pushing in",
        duration: 4,
      },
      {
        scene: "Wide establishing view of {place}",
        motion: "Slow pan right",
        duration: 4,
        still: "pan-right",
      },
      {
        scene: "{character} exploring the streets of {place}, laughing",
        motion: "Follow shot from behind",
        duration: 5,
      },
      {
        scene: "{character} at a viewpoint over {place} at sunset",
        motion: "Slow orbit",
        duration: 5,
        transition: "fade",
      },
      {
        scene: "{place} at night, lights glowing",
        motion: "Slow zoom out",
        duration: 4,
        still: "zoom-out",
      },
    ],
    texts: [
      {
        text: "{place}",
        start: 4,
        end: 7.5,
        position: "center",
        style: "title",
      },
    ],
  },
  {
    id: "story-teaser",
    name: "Story teaser",
    description: "A mood, a mystery and a reveal, with narration.",
    aspect: "16:9",
    styleId: "cinematic",
    musicPrompt: "Dark cinematic underscore, slow pulse, building tension",
    needs: { character: true, product: false, place: true },
    clips: [
      {
        scene: "Empty {place} at dusk, mist in the air",
        motion: "Very slow push-in",
        duration: 5,
        still: "zoom-in",
        narration: "Nobody comes here after dark.",
      },
      {
        scene: "{character} stepping into {place}, cautious, looking back",
        motion: "Slow tracking shot",
        duration: 5,
        narration: "Except {character}.",
      },
      {
        scene: "Close-up of {character}'s eyes, something reflected in them",
        motion: "Slow push-in",
        duration: 4,
        transition: "fade",
        narration: "And tonight, they found what they were looking for.",
      },
      {
        scene: "Silhouette of {character} against a bright light",
        motion: "Static, light flickers",
        duration: 4,
      },
    ],
    texts: [
      {
        text: "Coming soon",
        start: 15,
        end: 18,
        position: "center",
        style: "title",
      },
    ],
  },
  {
    id: "before-after",
    name: "Before and after",
    description: "A plain start, the change, the result.",
    aspect: "9:16",
    styleId: "editorial",
    musicPrompt: "Confident upbeat electronic, building to a drop",
    needs: { character: true, product: true, place: false },
    clips: [
      {
        scene: "{character} looking tired in plain clothes, flat light",
        motion: "Static",
        duration: 3,
        transition: "cut",
      },
      {
        scene: "{character} using {product}, a quick transformation moment",
        motion: "Fast push-in",
        duration: 3,
        transition: "cut",
      },
      {
        scene: "{character} glowing and confident, styled, beautiful light",
        motion: "Slow orbit",
        duration: 5,
      },
    ],
    texts: [
      { text: "Before", start: 0, end: 3, position: "top", style: "label" },
      { text: "After", start: 6, end: 11, position: "top", style: "label" },
    ],
  },
]

export function getTemplate(id: string): FilmTemplate | null {
  return FILM_TEMPLATES.find((template) => template.id === id) ?? null
}

/** The Cast picks a template is filled with: ids and the names to write. */
export type TemplatePicks = {
  character: { id: string; name: string } | null
  product: { id: string; name: string } | null
  place: { id: string; name: string } | null
}

const STAND_INS = {
  character: "the person",
  product: "the product",
  place: "the place",
}

/** A template sentence with the picks' names (or neutral stand-ins). */
export function fillSlots(text: string, picks: TemplatePicks): string {
  const name = (slot: keyof TemplatePicks) =>
    picks[slot]?.name ?? STAND_INS[slot]
  return text
    .replace(/\{character\}/g, name("character"))
    .replace(/\{product\}/g, name("product"))
    .replace(/\{place\}/g, name("place"))
    .replace(/^the /, "The ")
}

/**
 * The film fields a template sets: clips (with the picks in their Cast
 * slots), captions, style and music brief. Each clip continues from the
 * previous one, like a new clip on the page.
 */
export function applyTemplate(
  template: FilmTemplate,
  picks: TemplatePicks,
  makeId: () => string
): Pick<FilmInput, "aspect" | "styleId" | "musicPrompt" | "clips" | "texts"> {
  const clips: FilmClip[] = template.clips.map((part, index) => ({
    id: makeId(),
    scene: fillSlots(part.scene, picks),
    motion: part.motion,
    duration: part.duration,
    characterId: picks.character?.id ?? null,
    lookId: null,
    locationId: /\{place\}/.test(part.scene) ? (picks.place?.id ?? null) : null,
    productIds:
      /\{product\}/.test(part.scene) && picks.product ? [picks.product.id] : [],
    continueFromPrevious: index > 0,
    frameUrl: null,
    videoUrl: null,
    narration: part.narration ? fillSlots(part.narration, picks) : "",
    narrationUrl: null,
    ...DEFAULT_CLIP_EDIT,
    ...(part.transition ? { transition: part.transition } : {}),
    still: part.still ?? null,
  }))
  return {
    aspect: template.aspect,
    styleId: template.styleId,
    musicPrompt: template.musicPrompt,
    clips,
    texts: template.texts.map((text) => ({
      ...text,
      id: makeId(),
      text: fillSlots(text.text, picks),
    })),
  }
}

// script to film (decision 13.100) ---------------------------------------------

/** Reading pace for narration, words per second (an unhurried voice). */
export const WORDS_PER_SECOND = 2.5
export const MAX_SCRIPT_CHARS = 20_000

/**
 * A script as scenes: blank lines separate scenes; a single long paragraph
 * is split into sentence groups of about two sentences. Each scene keeps
 * its text, the narration its clip will read.
 */
export function scriptScenes(script: string): string[] {
  const text = script.replace(/\r/g, "").trim()
  if (!text) return []
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
  if (paragraphs.length > 1) return paragraphs
  const sentences = text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]*/g) ?? [text]
  const scenes: string[] = []
  for (let i = 0; i < sentences.length; i += 2)
    scenes.push(
      sentences
        .slice(i, i + 2)
        .map((sentence) => sentence.trim())
        .join(" ")
    )
  return scenes.filter(Boolean)
}

/** How long a line takes to read, clamped to a clip's 3–15 s. */
export function readingSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length
  return Math.min(15, Math.max(3, Math.ceil(words / WORDS_PER_SECOND)))
}

/**
 * A film from a script: one clip per scene, its narration the scene's text
 * (cut to the narration limit), its picture described by the same text with
 * the character named, and a length that fits the line. Dips between
 * clips, captions left for "Captions from narration" once voiced.
 */
export function filmFromScript(
  script: string,
  picks: TemplatePicks,
  makeId: () => string,
  maxClips: number
): Pick<FilmInput, "clips"> {
  const scenes = scriptScenes(script.slice(0, MAX_SCRIPT_CHARS)).slice(
    0,
    maxClips
  )
  const who = picks.character?.name
  return {
    clips: scenes.map((text, index) => ({
      id: makeId(),
      scene: (who ? `${who}: ${text}` : text).slice(0, 1500),
      motion: "Gentle, natural camera movement",
      duration: readingSeconds(text),
      characterId: picks.character?.id ?? null,
      lookId: null,
      locationId: picks.place?.id ?? null,
      productIds: picks.product ? [picks.product.id] : [],
      continueFromPrevious: index > 0,
      frameUrl: null,
      videoUrl: null,
      narration: text.slice(0, 1000),
      narrationUrl: null,
      ...DEFAULT_CLIP_EDIT,
    })),
  }
}

// your own films as templates (decision 13.109) -------------------------------

/** The film fields copying another film sets (everything but the title). */
export type CopiedFilm = Omit<FilmInput, "title">

/**
 * Another of the user's films as a starting point: its clips (scenes,
 * motion, lengths, Cast slots, transitions, still motion, narration lines),
 * captions, style, voice, music brief, grade, mix and platform, with new
 * ids and every made file cleared (frames, videos, voices, music) so the
 * new film is made fresh. Trims reset, since they belonged to the old
 * videos.
 */
export function filmAsTemplate(
  source: FilmInput,
  makeId: () => string
): CopiedFilm {
  return {
    aspect: source.aspect,
    styleId: source.styleId,
    voiceId: source.voiceId,
    musicPrompt: source.musicPrompt,
    musicUrl: null,
    texts: source.texts.map((text) => ({ ...text, id: makeId() })),
    audio: { ...source.audio },
    grade: { ...source.grade },
    platform: source.platform,
    clips: source.clips.map((clip) => ({
      ...clip,
      id: makeId(),
      productIds: [...clip.productIds],
      frameUrl: null,
      videoUrl: null,
      narrationUrl: null,
      trimStart: DEFAULT_CLIP_EDIT.trimStart,
      trimEnd: DEFAULT_CLIP_EDIT.trimEnd,
    })),
  }
}
