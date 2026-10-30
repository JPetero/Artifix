import {
  pipRect,
  type PipItem,
  ENTRANCE_SECONDS,
  EXIT_SECONDS,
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
  music: {
    file: string
    volume: number
    duck: boolean
    fade_in: number
    fade_out: number
  } | null
  grade: Grade | null
  /** Picture-in-picture items, boxes in pixels of the frame (13.134). */
  pips: {
    file: string
    kind: "video" | "image"
    start: number
    end: number
    x: number
    y: number
    width: number
    height: number
    circle: boolean
    sound: boolean
  }[]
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
    // Where the drawn caption changes: its ends, each step of an entrance
    // or exit (13.124), and each spoken word of a word-by-word caption.
    const cuts = new Set([round(text.start), round(text.end)])
    const animated = (text.animation ?? "none") !== "none"
    if (animated) {
      for (
        let t = text.start;
        t < text.start + ENTRANCE_SECONDS;
        t += ANIMATION_STEP
      )
        cuts.add(round(Math.min(text.end, t)))
      cuts.add(round(Math.min(text.end, text.start + ENTRANCE_SECONDS)))
      if (text.animation === "fade")
        for (let t = text.end - EXIT_SECONDS; t < text.end; t += ANIMATION_STEP)
          cuts.add(round(Math.max(text.start, t)))
    }
    if (text.style === "words") {
      const step = 0.02
      let word = spokenWord(text, text.start)
      for (let t = text.start + step; t < text.end; t += step) {
        const now = spokenWord(text, t)
        if (now !== word) cuts.add(round(t))
        word = now
      }
    }
    const times = [...cuts]
      .filter((t) => t >= text.start && t <= text.end)
      .sort((a, b) => a - b)
    const frames: CaptionFrame[] = []
    for (let i = 0; i + 1 < times.length; i++)
      frames.push({ text, at: times[i]!, start: times[i]!, end: times[i + 1]! })
    return frames.filter((frame) => frame.end > frame.start)
  })
}

/** Seconds between the drawn steps of a caption's entrance (20 per second). */
export const ANIMATION_STEP = 0.05

/** The files a render needs on the engine, by URL, each named once. */
export function renderFiles(
  clips: readonly TimelineClip[],
  musicUrl: string | null,
  pips: readonly Pick<PipItem, "url">[] = []
): string[] {
  const urls = clips.flatMap((clip) => [
    isStill(clip) ? clip.frameUrl! : clip.videoUrl,
    clip.narrationUrl,
  ])
  return [
    ...new Set(
      [...urls, musicUrl, ...pips.map((p) => p.url)].filter(
        (u): u is string => !!u
      )
    ),
  ]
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
  /** Picture-in-picture items with their media's size (13.134). */
  pips?: readonly { item: PipItem; media: { width: number; height: number } }[]
  zone?: { top: number; right: number; bottom: number }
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
          fade_in: input.audio.fadeIn ?? 0,
          fade_out: input.audio.fadeOut ?? 0,
        }
      : null,
    grade: neutral ? null : input.grade,
    pips: (input.pips ?? [])
      .filter(({ item }) => item.start < total)
      .map(({ item, media }) => ({
        file: input.name(item.url),
        kind: item.kind,
        start: item.start,
        end: Math.min(item.end, total),
        ...pipRect(input, media, item, input.zone),
        circle: item.shape === "circle",
        sound: item.sound,
      })),
  }
}

/**
 * The film's overlay as one image sequence (decision 13.132): the caption
 * frames cut into segments where what shows stays the same, each segment
 * drawing every caption frame on screen in it. With `always` (a logo on
 * every frame) segments cover the whole film; otherwise only where a
 * caption shows. The engine then reads one input instead of hundreds, and
 * segments with the same captions share one image (`key`).
 */
export function overlaySegments(
  frames: readonly CaptionFrame[],
  total: number,
  always = false
): { start: number; end: number; frames: CaptionFrame[]; key: string }[] {
  const cuts = new Set<number>([0, round(total)])
  for (const frame of frames) {
    if (frame.start < total) cuts.add(round(frame.start))
    if (frame.end < total) cuts.add(round(frame.end))
  }
  const times = [...cuts].filter((t) => t <= total).sort((a, b) => a - b)
  const out: {
    start: number
    end: number
    frames: CaptionFrame[]
    key: string
  }[] = []
  for (let i = 0; i + 1 < times.length; i++) {
    const start = times[i]!
    const end = times[i + 1]!
    const showing = frames.filter((f) => f.start <= start && f.end > start)
    if (!showing.length && !always) continue
    const key = showing.map((f) => `${f.text.id}@${f.at}`).join("|")
    const last = out.at(-1)
    if (last && last.end === start && last.key === key) last.end = end
    else out.push({ start, end, frames: showing, key })
  }
  return out
}
