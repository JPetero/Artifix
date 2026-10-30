import {
  isNeutralGrade,
  isStill,
  layoutTimeline,
  spokenWord,
  STILL_ZOOM,
  type AudioMix,
  type Grade,
  type TextOverlay,
  type TimelineClip,
} from "./timeline"

/**
 * Full-quality export on the engine (decision 13.106): the film as the
 * description the ArtifixRenderFilm node takes
 * (comfyui/artifix_nodes/film_render.py, version 1). Every time is placed
 * here by the same layout the preview uses, so the engine only follows it.
 * Captions are drawn by the browser (the compositor's drawText) into
 * transparent PNGs, one per caption, or one per spoken word for word-by-
 * word captions, so they look exactly like the preview. Pure.
 */

export const RENDER_SPEC_VERSION = 1

export type RenderClip = {
  file: string
  kind: "video" | "image"
  start: number
  from: number
  length: number
  out: TimelineClip["transition"]
  overlap: number
  dip_in: number
  dip_out: number
  motion: TimelineClip["still"]
  zoom: number
  /** Video seconds per film second (13.119). */
  speed: number
  /** The clip's own sound level, 0 muted … 2 (13.122). */
  volume: number
}

export type RenderSpec = {
  version: typeof RENDER_SPEC_VERSION
  width: number
  height: number
  fps: number
  total: number
  clips: RenderClip[]
  overlays: { file: string; start: number; end: number }[]
  voices: { file: string; at: number }[]
  music: { file: string; volume: number; duck: boolean } | null
  grade: Grade | null
}

/** A caption image to draw: the caption as it looks at time `at`. */
export type CaptionFrame = {
  text: TextOverlay
  at: number
  start: number
  end: number
}

const round = (value: number) => Math.round(value * 1000) / 1000

/**
 * The caption images a film needs: one per caption, and for word-by-word
 * captions one per word, shown while that word is spoken.
 */
export function captionFrames(texts: readonly TextOverlay[]): CaptionFrame[] {
  return texts.flatMap((text) => {
    if (text.end <= text.start) return []
    if (text.style !== "words")
      return [{ text, at: text.start, start: text.start, end: text.end }]
    // Walk the caption in small steps and cut where the spoken word changes.
    const frames: CaptionFrame[] = []
    const step = 0.02
    let from = text.start
    let word = spokenWord(text, from)
    for (let t = text.start + step; t < text.end + step / 2; t += step) {
      const now = t >= text.end ? -2 : spokenWord(text, t)
      if (now === word) continue
      const end = Math.min(text.end, round(t))
      frames.push({ text, at: from, start: round(from), end })
      from = end
      word = now
    }
    return frames.filter((frame) => frame.end > frame.start)
  })
}

/** The files a render needs on the engine, by URL, each named once. */
export function renderFiles(
  clips: readonly TimelineClip[],
  musicUrl: string | null
): string[] {
  const urls = clips.flatMap((clip) => [
    isStill(clip) ? clip.frameUrl! : clip.videoUrl,
    clip.narrationUrl,
  ])
  return [...new Set([...urls, musicUrl].filter((u): u is string => !!u))]
}

/**
 * The description for clips that can play (videos, or stills with motion).
 * `name(url)` gives each uploaded file's name on the engine; `captions`
 * the uploaded caption images with their times.
 */
export function renderSpec(input: {
  clips: readonly TimelineClip[]
  videoLengths: Readonly<Record<string, number>>
  width: number
  height: number
  audio: AudioMix
  musicUrl: string | null
  grade: Grade | null
  name: (url: string) => string
  captions: readonly { file: string; start: number; end: number }[]
}): RenderSpec {
  const { placed, total } = layoutTimeline(input.clips, input.videoLengths)
  const byId = new Map(input.clips.map((clip) => [clip.id, clip]))
  const clips = placed.map((p): RenderClip => {
    const clip = byId.get(p.id)!
    const still = isStill(clip)
    return {
      file: input.name(still ? clip.frameUrl! : clip.videoUrl!),
      kind: still ? "image" : "video",
      start: p.start,
      from: still ? 0 : p.sourceStart,
      length: round(p.end - p.start),
      out: clip.transition,
      overlap: p.fadeOut,
      dip_in: p.dipIn,
      dip_out: p.dipOut,
      motion: still ? clip.still : null,
      zoom: STILL_ZOOM,
      speed: p.speed,
      volume: clip.volume ?? 1,
    }
  })
  const voices = placed.flatMap((p) => {
    const url = byId.get(p.id)?.narrationUrl
    return url ? [{ file: input.name(url), at: p.start }] : []
  })
  const neutral = !input.grade || isNeutralGrade(input.grade)
  return {
    version: RENDER_SPEC_VERSION,
    width: input.width,
    height: input.height,
    fps: 30,
    total,
    clips,
    overlays: input.captions
      .filter((c) => c.start < total && c.end > c.start)
      .map((c) => ({ ...c, end: Math.min(c.end, total) })),
    voices,
    music: input.musicUrl
      ? {
          file: input.name(input.musicUrl),
          volume: input.audio.musicVolume,
          duck: input.audio.duck,
        }
      : null,
    grade: neutral ? null : input.grade,
  }
}
