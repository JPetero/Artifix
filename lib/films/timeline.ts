/**
 * The Video Studio timeline (decision 13.93), Phase A of the editor plan:
 * a film is a description (tracks of clips, captions and audio settings),
 * never a rendered file. Editing only changes this description; the preview
 * and the export both read it through the pure functions below, so what
 * plays is exactly what exports. Pure: safe in client components, server
 * code and tests.
 */

export const TRANSITIONS = [
  "black",
  "fade",
  "cut",
  "slide",
  "zoom",
  "whip",
] as const
export type Transition = (typeof TRANSITIONS)[number]

/**
 * Motion for a still frame used as a clip (decision 13.95): a slow zoom or
 * pan over the frame, so a clip needs no video generation at all.
 */
export const STILL_MOTIONS = [
  "zoom-in",
  "zoom-out",
  "pan-left",
  "pan-right",
  // A freeze frame holds still (13.125).
  "hold",
] as const
export type StillMotion = (typeof STILL_MOTIONS)[number]

export const TEXT_POSITIONS = ["top", "center", "bottom"] as const
export type TextPosition = (typeof TEXT_POSITIONS)[number]

export const TEXT_STYLES = ["caption", "title", "label", "words"] as const
export type TextStyle = (typeof TEXT_STYLES)[number]

export const TEXT_MAX = 200
export const MAX_TEXTS = 100
/** A crossfade between two clips, in seconds. */
export const FADE_SECONDS = 0.5
/**
 * How long each overlapping transition takes (decision 13.102): both clips
 * play together for this long, capped at half of the shorter clip.
 */
export const OVERLAP_SECONDS: Partial<Record<Transition, number>> = {
  fade: FADE_SECONDS,
  slide: 0.5,
  zoom: 0.5,
  whip: 0.3,
}
/**
 * A dip to black at a clip edge, in seconds (at most a quarter of the
 * clip): decision 13.85's soft edges, kept as the default transition.
 */
export const DIP_SECONDS = 0.25
/** The shortest a trimmed clip may be, in seconds. */
export const MIN_CLIP_SECONDS = 0.5
/** Music volume while a narration line plays (ducking). */
export const DUCKED_GAIN = 0.12
export const DEFAULT_MUSIC_VOLUME = 0.35

/** A clip's cut: which part of its video plays, and how it ends. */
export type ClipEdit = {
  /** Seconds skipped at the start of the clip's video. */
  trimStart: number
  /** Where the clip's video stops (seconds into it); null = its end. */
  trimEnd: number | null
  /** How this clip hands over to the next one. */
  transition: Transition
  /** Play the frame with this motion when the clip has no video. */
  still: StillMotion | null
  /** Playback speed of the clip's video (13.119): 0.5 slow … 2 fast. */
  speed: number
  /** The clip's own sound (13.122): 0 muted, 1 as recorded, up to 2. */
  volume: number
}

export const MAX_CLIP_VOLUME = 2

/** The clip speeds the editor offers (decision 13.119). */
export const SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const

/** A caption or title on the text track, in film time. */
export type TextOverlay = {
  id: string
  text: string
  start: number
  end: number
  position: TextPosition
  style: TextStyle
  /** How the caption comes in (13.124); none when unset. */
  animation?: TextAnimation
  /** The caption's colour and typeface (13.130); white sans when unset. */
  color?: TextColor
  font?: TextFont
}

/** Caption colours (decision 13.130): fill, and the outline drawn round it. */
export const TEXT_COLORS = {
  white: { fill: "#ffffff", outline: "rgba(0,0,0,0.85)" },
  yellow: { fill: "#ffd84d", outline: "rgba(0,0,0,0.85)" },
  red: { fill: "#ff4d5e", outline: "rgba(0,0,0,0.85)" },
  cyan: { fill: "#5ce1ff", outline: "rgba(0,0,0,0.85)" },
  black: { fill: "#111111", outline: "rgba(255,255,255,0.9)" },
} as const
export type TextColor = keyof typeof TEXT_COLORS

/** Caption typefaces: system font stacks, so nothing is downloaded. */
export const TEXT_FONTS = {
  sans: "system-ui, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  rounded:
    "ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', 'Varela Round', system-ui, sans-serif",
  condensed:
    "Impact, 'Arial Narrow Bold', 'Roboto Condensed', sans-serif-condensed, sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
} as const
export type TextFont = keyof typeof TEXT_FONTS

/** The highlight of the spoken word: yellow, or white on yellow captions. */
export function spokenColor(color: TextColor | undefined): string {
  return color === "yellow" ? "#ffffff" : "#ffd84d"
}

/** Caption entrances (decision 13.124). */
export const TEXT_ANIMATIONS = ["none", "pop", "fade", "rise"] as const
export type TextAnimation = (typeof TEXT_ANIMATIONS)[number]
export const ENTRANCE_SECONDS = 0.3
export const EXIT_SECONDS = 0.2

/**
 * A caption's look at film time `t` through its entrance: opacity, size
 * and how far below its place it is (a share of the frame's height).
 * Pop grows in with a small overshoot, fade fades in and out, rise slides
 * up while fading in.
 */
export function textMotion(
  text: Pick<TextOverlay, "start" | "end" | "animation">,
  t: number
): { alpha: number; scale: number; rise: number } {
  const still = { alpha: 1, scale: 1, rise: 0 }
  const kind = text.animation ?? "none"
  if (kind === "none") return still
  const span = Math.max(
    0.05,
    Math.min(ENTRANCE_SECONDS, (text.end - text.start) / 2)
  )
  const p = Math.max(0, Math.min(1, (t - text.start) / span))
  const ease = 1 - (1 - p) ** 3
  if (kind === "pop") {
    // easeOutBack: 0.6 → a touch over 1 → 1.
    const c = 1.70158
    const back = 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2
    return { alpha: Math.min(1, p * 2), scale: 0.6 + 0.4 * back, rise: 0 }
  }
  if (kind === "rise") return { alpha: ease, scale: 1, rise: 0.04 * (1 - ease) }
  // fade: in, and out over the last EXIT_SECONDS.
  const out = Math.max(
    0.05,
    Math.min(EXIT_SECONDS, (text.end - text.start) / 2)
  )
  const leaving = Math.max(0, Math.min(1, (text.end - t) / out))
  return { alpha: Math.min(ease, leaving), scale: 1, rise: 0 }
}

export type AudioMix = {
  /** Music level, 0–1. */
  musicVolume: number
  /** Lower the music under narration lines. */
  duck: boolean
  /** Music fade in at the start and out at the end, seconds (13.138). */
  fadeIn?: number
  fadeOut?: number
}

export const MAX_MUSIC_FADE = 5

export const DEFAULT_CLIP_EDIT: ClipEdit = {
  trimStart: 0,
  trimEnd: null,
  transition: "black",
  still: null,
  speed: 1,
  volume: 1,
}

export const DEFAULT_AUDIO_MIX: AudioMix = {
  musicVolume: DEFAULT_MUSIC_VOLUME,
  duck: true,
}

type Check<T> = { ok: true; value: T } | { ok: false; error: string }

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function seconds(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value * 100) / 100
    : null
}

/** A clip's edit from the editor; bad values fall back to the defaults. */
export function parseClipEdit(raw: Record<string, unknown>): ClipEdit {
  const trimStart = seconds(raw.trimStart) ?? 0
  const end = seconds(raw.trimEnd)
  return {
    trimStart,
    trimEnd: end !== null && end >= trimStart + MIN_CLIP_SECONDS ? end : null,
    transition: isTransition(raw.transition) ? raw.transition : "black",
    still: (STILL_MOTIONS as readonly unknown[]).includes(raw.still)
      ? (raw.still as StillMotion)
      : null,
    speed: (SPEEDS as readonly unknown[]).includes(raw.speed)
      ? (raw.speed as number)
      : 1,
    volume: clipVolume(raw.volume),
  }
}

/** A clip's sound level from the editor: 0–2 in steps of 0.05, else 1. */
export function clipVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1
  return Math.round(Math.min(MAX_CLIP_VOLUME, Math.max(0, value)) * 20) / 20
}

export function parseAudioMix(raw: Record<string, unknown>): AudioMix {
  const volume =
    typeof raw.musicVolume === "number" && Number.isFinite(raw.musicVolume)
      ? Math.min(1, Math.max(0, Math.round(raw.musicVolume * 100) / 100))
      : DEFAULT_MUSIC_VOLUME
  const fade = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.round(Math.min(MAX_MUSIC_FADE, Math.max(0, value)) * 10) / 10
      : 0
  const fadeIn = fade(raw.fadeIn)
  const fadeOut = fade(raw.fadeOut)
  return {
    musicVolume: volume,
    duck: raw.duck !== false,
    ...(fadeIn ? { fadeIn } : {}),
    ...(fadeOut ? { fadeOut } : {}),
  }
}

/** The text track from the editor: valid, sorted by start time. */
export function parseTexts(value: unknown): Check<TextOverlay[]> {
  if (value === undefined) return { ok: true, value: [] }
  if (!Array.isArray(value))
    return { ok: false, error: "Captions are invalid." }
  if (value.length > MAX_TEXTS)
    return { ok: false, error: `A film holds up to ${MAX_TEXTS} captions.` }
  const ids = new Set<string>()
  const texts: TextOverlay[] = []
  for (const raw of value as unknown[]) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !UUID.test(raw.id))
      return { ok: false, error: "Captions are invalid." }
    if (ids.has(raw.id)) return { ok: false, error: "Captions are invalid." }
    ids.add(raw.id)
    const text =
      typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim() : ""
    if (!text) return { ok: false, error: "Every caption needs text." }
    if (text.length > TEXT_MAX)
      return {
        ok: false,
        error: `Keep each caption under ${TEXT_MAX} characters.`,
      }
    const start = seconds(raw.start)
    const end = seconds(raw.end)
    if (start === null || end === null || end <= start)
      return { ok: false, error: "A caption must end after it starts." }
    texts.push({
      id: raw.id,
      text,
      start,
      end,
      position: (TEXT_POSITIONS as readonly unknown[]).includes(raw.position)
        ? (raw.position as TextPosition)
        : "bottom",
      style: (TEXT_STYLES as readonly unknown[]).includes(raw.style)
        ? (raw.style as TextStyle)
        : "caption",
      ...((TEXT_ANIMATIONS as readonly unknown[]).includes(raw.animation) &&
      raw.animation !== "none"
        ? { animation: raw.animation as TextAnimation }
        : {}),
      ...(typeof raw.color === "string" &&
      raw.color in TEXT_COLORS &&
      raw.color !== "white"
        ? { color: raw.color as TextColor }
        : {}),
      ...(typeof raw.font === "string" &&
      raw.font in TEXT_FONTS &&
      raw.font !== "sans"
        ? { font: raw.font as TextFont }
        : {}),
    })
  }
  texts.sort((a, b) => a.start - b.start)
  return { ok: true, value: texts }
}

// layout --------------------------------------------------------------------

/** What the layout needs of a clip. */
export type TimelineClip = ClipEdit & {
  id: string
  /** The clip's planned length (its video's length when it is unknown). */
  duration: number
  videoUrl: string | null
  frameUrl: string | null
  narrationUrl: string | null
}

/** A clip that can play: its video, or its frame with still motion. */
export function isPlayable(
  clip: Pick<TimelineClip, "videoUrl" | "frameUrl" | "still">
): boolean {
  return Boolean(clip.videoUrl) || Boolean(clip.frameUrl && clip.still)
}

/** A clip that plays its frame as a still (no video). */
export function isStill(
  clip: Pick<TimelineClip, "videoUrl" | "frameUrl" | "still">
): boolean {
  return !clip.videoUrl && Boolean(clip.frameUrl && clip.still)
}

/** How far a still has zoomed or panned at `progress` (0–1) of its clip. */
export const STILL_ZOOM = 0.15

/**
 * The still's scale and offset at `progress`: a zoom grows (or shrinks)
 * 15 % about the centre; a pan holds 15 % zoom and slides across its
 * margin. Offsets are fractions of the frame's width.
 */
export function stillTransform(
  motion: StillMotion,
  progress: number
): { scale: number; x: number } {
  const p = Math.max(0, Math.min(1, progress))
  const margin = STILL_ZOOM / 2 / (1 + STILL_ZOOM)
  switch (motion) {
    case "zoom-in":
      return { scale: 1 + STILL_ZOOM * p, x: 0 }
    case "zoom-out":
      return { scale: 1 + STILL_ZOOM * (1 - p), x: 0 }
    case "pan-left":
      return { scale: 1 + STILL_ZOOM, x: margin * (1 - 2 * p) }
    case "pan-right":
      return { scale: 1 + STILL_ZOOM, x: -margin * (1 - 2 * p) }
    case "hold":
      return { scale: 1, x: 0 }
  }
}

/** One clip placed on the film's timeline. */
export type Placed = {
  id: string
  index: number
  /** Film time this clip starts and ends. */
  start: number
  end: number
  /** Seconds into the clip's video at its start and end. */
  sourceStart: number
  sourceEnd: number
  /** Video seconds per film second (13.119). */
  speed: number
  /** Overlap with the next clip, seconds (0 for a dip or a cut). */
  fadeOut: number
  /** How this clip leaves (into the next) and arrives (from the previous). */
  outTransition: Transition
  inTransition: Transition
  /** Overlap with the previous clip, seconds (its fadeOut). */
  fadeIn: number
  /** Dip from and to black at this clip's edges, seconds (0 when none). */
  dipIn: number
  dipOut: number
}

/** How long a clip plays after its trims. */
export function clipSeconds(clip: TimelineClip, videoLength?: number): number {
  const length = videoLength ?? clip.duration
  const end = Math.min(length, clip.trimEnd ?? length)
  const source = end - Math.min(clip.trimStart, end)
  // A still has no video to speed up; its length is its own.
  const speed = isStill(clip) ? 1 : speedOf(clip)
  return Math.max(MIN_CLIP_SECONDS, round(source / speed))
}

/** A clip's playback speed, 1 when unset (films saved before 13.119). */
export function speedOf(clip: Partial<Pick<ClipEdit, "speed">>): number {
  return clip.speed && clip.speed > 0 ? clip.speed : 1
}

/**
 * Places the clips one after another. A fade overlaps the next clip by
 * FADE_SECONDS (capped at half of the shorter clip), so the film gets
 * shorter by that overlap, as in every editor. `lengths` gives the real
 * video lengths where the player knows them.
 */
export function layoutTimeline(
  clips: readonly TimelineClip[],
  lengths: Readonly<Record<string, number>> = {}
): { placed: Placed[]; total: number } {
  const placed: Placed[] = []
  let at = 0
  clips.forEach((clip, index) => {
    const playing = clipSeconds(clip, lengths[clip.id])
    const next = clips[index + 1]
    const nextSeconds = next ? clipSeconds(next, lengths[next.id]) : 0
    const overlap = OVERLAP_SECONDS[clip.transition]
    const fadeOut =
      overlap && next ? Math.min(overlap, playing / 2, nextSeconds / 2) : 0
    const sourceStart = Math.min(clip.trimStart, lengths[clip.id] ?? Infinity)
    const speed = isStill(clip) ? 1 : speedOf(clip)
    const previous = index > 0 ? clips[index - 1] : undefined
    const dip = (seconds: number) => Math.min(DIP_SECONDS, seconds / 4)
    const dipOut = clip.transition === "black" && next ? dip(playing) : 0
    const dipIn =
      previous?.transition === "black"
        ? Math.min(
            dip(playing),
            dip(clipSeconds(previous, lengths[previous.id]))
          )
        : 0
    placed.push({
      id: clip.id,
      index,
      start: round(at),
      end: round(at + playing),
      sourceStart,
      sourceEnd: round(sourceStart + playing * speed),
      speed,
      fadeOut: round(fadeOut),
      outTransition: clip.transition,
      inTransition: previous?.transition ?? "cut",
      fadeIn: placed.at(-1)?.fadeOut ?? 0,
      dipIn: round(dipIn),
      dipOut: round(dipOut),
    })
    at += playing - fadeOut
  })
  const last = placed.at(-1)
  return { placed, total: last ? last.end : 0 }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** Where a clip is drawn: offset (in canvas widths), zoom and blur (in px at 1080). */
export type FrameMotion = { x: number; scale: number; blur: number }

const STILL: FrameMotion = { x: 0, scale: 1, blur: 0 }

/**
 * A clip's motion and opacity through its transitions; `out` and `into`
 * run 0→1 across the overlap with the next and the previous clip.
 */
function transitionMotion(
  outKind: Transition,
  out: number,
  inKind: Transition,
  into: number
): FrameMotion & { opacity: number } {
  const ease = (p: number) => p * p * (3 - 2 * p)
  let x = 0
  let scale = 1
  let blur = 0
  let opacity = 1
  if (out > 0) {
    const p = ease(out)
    if (outKind === "fade") opacity = 1 - out
    else if (outKind === "slide") x = -p
    else if (outKind === "zoom") {
      scale = 1 + 0.6 * p
      opacity = 1 - p
    } else if (outKind === "whip") {
      x = -p
      blur = 40 * Math.sin(Math.PI * out)
    }
  }
  if (into < 1) {
    const p = ease(into)
    if (inKind === "slide") x = 1 - p
    else if (inKind === "zoom") scale = 0.85 + 0.15 * p
    else if (inKind === "whip") {
      x = 1 - p
      blur = 40 * Math.sin(Math.PI * into)
    }
  }
  return { x, scale, blur, opacity }
}

/**
 * What shows at film time `t`: the clip, how far into its video, its
 * opacity (below 1 while it fades out; the next clip then draws beneath)
 * and its motion through a slide, zoom or whip.
 */
export function framesAt(
  placed: readonly Placed[],
  t: number
): {
  clip: Placed
  sourceTime: number
  opacity: number
  motion: FrameMotion
}[] {
  const out: {
    clip: Placed
    sourceTime: number
    opacity: number
    motion: FrameMotion
  }[] = []
  for (const clip of placed) {
    if (t < clip.start || t >= clip.end) continue
    const fadeFrom = clip.end - clip.fadeOut
    const leaving =
      clip.fadeOut > 0 && t > fadeFrom ? (t - fadeFrom) / clip.fadeOut : 0
    const arriving = clip.fadeIn > 0 ? (t - clip.start) / clip.fadeIn : 1
    const { opacity: moved, ...motion } = transitionMotion(
      clip.outTransition,
      Math.min(1, leaving),
      clip.inTransition,
      Math.min(1, arriving)
    )
    const dipIn = clip.dipIn > 0 ? (t - clip.start) / clip.dipIn : 1
    const dipOut = clip.dipOut > 0 ? (clip.end - t) / clip.dipOut : 1
    const opacity = Math.min(moved, dipIn, dipOut)
    const still = motion.x === 0 && motion.scale === 1 && motion.blur === 0
    out.push({
      clip,
      sourceTime: round(clip.sourceStart + (t - clip.start) * clip.speed),
      opacity: Math.max(0, Math.min(1, opacity)),
      motion: still
        ? STILL
        : {
            x: round(motion.x),
            scale: round(motion.scale),
            blur: round(motion.blur),
          },
    })
  }
  return out
}

/** A known transition name. */
export function isTransition(value: unknown): value is Transition {
  return (TRANSITIONS as readonly unknown[]).includes(value)
}

/**
 * Word-by-word captions (decision 13.103): which word of a caption is being
 * spoken at film time `t`, timing each word by its length (plus one for the
 * pause after it), as a voice reads. -1 before the caption starts.
 */
export function spokenWord(
  text: Pick<TextOverlay, "text" | "start" | "end">,
  t: number
): number {
  const words = text.text.split(/\s+/).filter(Boolean)
  if (!words.length || t < text.start) return -1
  const weights = words.map((word) => word.length + 1)
  const total = weights.reduce((sum, w) => sum + w, 0)
  const span = Math.max(0.001, text.end - text.start)
  let at = ((t - text.start) / span) * total
  for (let i = 0; i < words.length; i++) {
    at -= weights[i]!
    if (at < 0) return i
  }
  return words.length - 1
}

/** Frames sampled from each clip's video for its track filmstrip (13.104). */
export const STRIP_FRAMES = 8

/** When the filmstrip frames are taken: the middle of eighths of the video. */
export function stripTimes(length: number): number[] {
  if (!(length > 0)) return []
  return Array.from({ length: STRIP_FRAMES }, (_, i) =>
    round(((i + 0.5) / STRIP_FRAMES) * length)
  )
}

/**
 * The filmstrip frames inside a clip's trimmed part (source seconds from
 * and to): their indexes, or the nearest one when the part is shorter than
 * one sample.
 */
export function stripInRange(
  times: readonly number[],
  from: number,
  to: number
): number[] {
  const inside = times.flatMap((time, i) =>
    time >= from && time <= to ? [i] : []
  )
  if (inside.length || !times.length) return inside
  const middle = (from + to) / 2
  let best = 0
  times.forEach((time, i) => {
    if (Math.abs(time - middle) < Math.abs(times[best]! - middle)) best = i
  })
  return [best]
}

/** The captions on screen at film time `t`. */
export function textsAt(
  texts: readonly TextOverlay[],
  t: number
): TextOverlay[] {
  return texts.filter((text) => t >= text.start && t < text.end)
}

/** Film-time spans where narration plays (each line from its clip's start). */
export function narrationSpans(
  placed: readonly Placed[],
  clips: readonly TimelineClip[],
  lineLengths: Readonly<Record<string, number>>
): { start: number; end: number }[] {
  const byId = new Map(clips.map((clip) => [clip.id, clip]))
  return placed.flatMap((p) => {
    const clip = byId.get(p.id)
    const length = lineLengths[p.id]
    if (!clip?.narrationUrl || !length) return []
    return [{ start: p.start, end: round(p.start + length) }]
  })
}

/** The music's gain at film time `t`, ducked under narration. */
export function musicGainAt(
  mix: AudioMix,
  spans: readonly { start: number; end: number }[],
  t: number,
  total = Infinity
): number {
  const speaking =
    mix.duck && spans.some((span) => t >= span.start && t < span.end)
  const level = speaking
    ? Math.min(mix.musicVolume, DUCKED_GAIN)
    : mix.musicVolume
  return level * musicFade(mix, t, total)
}

/** The music's fade at film time t: 0→1 over fadeIn, 1→0 over fadeOut. */
export function musicFade(mix: AudioMix, t: number, total: number): number {
  const into = mix.fadeIn ? Math.min(1, Math.max(0, t / mix.fadeIn)) : 1
  const left =
    mix.fadeOut && Number.isFinite(total)
      ? Math.min(1, Math.max(0, (total - t) / mix.fadeOut))
      : 1
  return Math.round(Math.min(into, left) * 1000) / 1000
}

/** "1:05.3" for 65.3 seconds. */
export function formatTime(t: number): string {
  const minutes = Math.floor(t / 60)
  const rest = t - minutes * 60
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`
}

/**
 * Splits a clip at film time `t` into two clips over the same video (the
 * CapCut "split" button). Answers null when `t` is not inside the clip, or
 * either half would be shorter than MIN_CLIP_SECONDS.
 */
export function splitClip<T extends TimelineClip>(
  clip: T,
  placed: Placed,
  t: number,
  newId: string
): [T, T] | null {
  const cut = round(placed.sourceStart + (t - placed.start) * placed.speed)
  if (
    (cut - placed.sourceStart) / placed.speed < MIN_CLIP_SECONDS ||
    (placed.sourceEnd - cut) / placed.speed < MIN_CLIP_SECONDS
  )
    return null
  return [
    { ...clip, trimEnd: cut, transition: "cut" as const },
    { ...clip, id: newId, trimStart: cut, trimEnd: clip.trimEnd },
  ]
}

// colour grade (decision 13.97) -------------------------------------------------

/** A film-wide colour grade: 1 = unchanged; warmth −1 (cool) … 1 (warm). */
export type Grade = {
  brightness: number
  contrast: number
  saturation: number
  warmth: number
}

export const DEFAULT_GRADE: Grade = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  warmth: 0,
}

/** One-click looks (our own settings). */
export const GRADE_LOOKS: readonly {
  id: string
  label: string
  grade: Grade
}[] = [
  { id: "natural", label: "Natural", grade: DEFAULT_GRADE },
  {
    id: "vivid",
    label: "Vivid",
    grade: { brightness: 1.03, contrast: 1.12, saturation: 1.3, warmth: 0.05 },
  },
  {
    id: "warm",
    label: "Warm",
    grade: { brightness: 1.02, contrast: 1.05, saturation: 1.08, warmth: 0.5 },
  },
  {
    id: "cool",
    label: "Cool",
    grade: { brightness: 1, contrast: 1.06, saturation: 0.95, warmth: -0.5 },
  },
  {
    id: "film",
    label: "Faded film",
    grade: { brightness: 1.04, contrast: 0.88, saturation: 0.82, warmth: 0.2 },
  },
  {
    id: "mono",
    label: "Mono",
    grade: { brightness: 1, contrast: 1.15, saturation: 0, warmth: 0 },
  },
]

const RANGES: Record<keyof Grade, [number, number]> = {
  brightness: [0.5, 1.5],
  contrast: [0.5, 1.5],
  saturation: [0, 2],
  warmth: [-1, 1],
}

/** A grade from the editor: each value clamped to its range, rounded. */
export function parseGrade(value: unknown): Grade {
  const raw = isRecord(value) ? value : {}
  const out = { ...DEFAULT_GRADE }
  for (const key of Object.keys(RANGES) as (keyof Grade)[]) {
    const v = raw[key]
    if (typeof v !== "number" || !Number.isFinite(v)) continue
    const [min, max] = RANGES[key]
    out[key] = Math.round(Math.min(max, Math.max(min, v)) * 100) / 100
  }
  return out
}

export function isNeutralGrade(grade: Grade): boolean {
  return (Object.keys(RANGES) as (keyof Grade)[]).every(
    (key) => grade[key] === DEFAULT_GRADE[key]
  )
}

/** The canvas/CSS filter for a grade ("none" when neutral). */
export function gradeFilter(grade: Grade): string {
  const parts: string[] = []
  if (grade.brightness !== 1) parts.push(`brightness(${grade.brightness})`)
  if (grade.contrast !== 1) parts.push(`contrast(${grade.contrast})`)
  if (grade.saturation !== 1) parts.push(`saturate(${grade.saturation})`)
  return parts.length ? parts.join(" ") : "none"
}

/**
 * Warmth as a soft-light wash over the frame: orange for warm, blue for
 * cool, at up to 25 % opacity. Null when neutral.
 */
export function warmthWash(
  grade: Grade
): { color: string; alpha: number } | null {
  if (grade.warmth === 0) return null
  return {
    color: grade.warmth > 0 ? "rgb(255,140,40)" : "rgb(40,120,255)",
    alpha: Math.round(Math.abs(grade.warmth) * 0.25 * 1000) / 1000,
  }
}

// drag to trim (decision 13.97) -------------------------------------------------

/**
 * A clip's trims after dragging one of its edges by `delta` seconds of film
 * time: the start edge moves trimStart, the end edge moves trimEnd, held
 * inside the video (`videoLength`) and at least MIN_CLIP_SECONDS long.
 */
export function dragTrim(
  clip: Pick<ClipEdit, "trimStart" | "trimEnd"> &
    Partial<Pick<ClipEdit, "speed">>,
  edge: "start" | "end",
  filmDelta: number,
  videoLength: number
): Pick<ClipEdit, "trimStart" | "trimEnd"> {
  // A drag moves film time; the trim is in the video's own time (13.119).
  const delta = filmDelta * speedOf(clip)
  const end = Math.min(videoLength, clip.trimEnd ?? videoLength)
  if (edge === "start") {
    const start = Math.min(
      end - MIN_CLIP_SECONDS,
      Math.max(0, clip.trimStart + delta)
    )
    return { trimStart: round(start), trimEnd: clip.trimEnd }
  }
  const next = Math.min(
    videoLength,
    Math.max(clip.trimStart + MIN_CLIP_SECONDS, end + delta)
  )
  return {
    trimStart: clip.trimStart,
    trimEnd: next >= videoLength - 0.01 ? null : round(next),
  }
}

// brand logo (decision 13.129) ------------------------------------------------

export const LOGO_CORNERS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const
export type LogoCorner = (typeof LOGO_CORNERS)[number]

/** A logo on every frame: the user's image, a corner, width and opacity. */
export type Logo = {
  url: string
  corner: LogoCorner
  /** Width as a share of the frame's short side, 0.08–0.3. */
  size: number
  /** 0.2–1. */
  opacity: number
}

export const DEFAULT_LOGO: Omit<Logo, "url"> = {
  corner: "top-right",
  size: 0.16,
  opacity: 0.9,
}

/** A logo from the editor, or null; values clamped and rounded. */
export function parseLogo(value: unknown): Logo | null {
  if (!isRecord(value) || typeof value.url !== "string" || !value.url)
    return null
  const clamp = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.round(Math.min(max, Math.max(min, v)) * 100) / 100
      : fallback
  return {
    url: value.url,
    corner: (LOGO_CORNERS as readonly unknown[]).includes(value.corner)
      ? (value.corner as LogoCorner)
      : DEFAULT_LOGO.corner,
    size: clamp(value.size, 0.08, 0.3, DEFAULT_LOGO.size),
    opacity: clamp(value.opacity, 0.2, 1, DEFAULT_LOGO.opacity),
  }
}

/**
 * Where the logo goes on a frame: its width from the short side, its
 * height from the image's shape, a 3% margin, and inside the platform's
 * safe area (`zone` shares of the frame kept clear at the top, right and
 * bottom).
 */
export function logoRect(
  frame: { width: number; height: number },
  image: { width: number; height: number },
  logo: Pick<Logo, "corner" | "size">,
  zone: { top: number; right: number; bottom: number } = {
    top: 0,
    right: 0,
    bottom: 0,
  }
): { x: number; y: number; width: number; height: number } {
  const short = Math.min(frame.width, frame.height)
  const width = Math.round(short * logo.size)
  const height = Math.round(width * (image.height / Math.max(1, image.width)))
  const margin = Math.round(short * 0.03)
  const left = margin
  const right = frame.width * (1 - zone.right) - margin - width
  const top = Math.max(margin, frame.height * zone.top)
  const bottom = frame.height * (1 - zone.bottom) - margin - height
  const x = logo.corner.endsWith("left") ? left : right
  const y = logo.corner.startsWith("top") ? top : bottom
  return { x: Math.round(x), y: Math.round(y), width, height }
}

// picture in picture (decision 13.134) ----------------------------------------

export const MAX_PIPS = 10

/** A video or picture over the film for a while: a face cam, a reaction. */
export type PipItem = {
  id: string
  url: string
  kind: "video" | "image"
  /** Film time it shows from and until. */
  start: number
  end: number
  corner: LogoCorner
  /** Width as a share of the frame's short side, 0.2–0.6. */
  size: number
  shape: "rect" | "circle"
  /** Play the video's own sound. */
  sound: boolean
}

/** The film's picture-in-picture items from the editor; bad ones dropped. */
export function parsePips(value: unknown): PipItem[] {
  if (!Array.isArray(value)) return []
  const out: PipItem[] = []
  for (const raw of value.slice(0, MAX_PIPS)) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !UUID.test(raw.id))
      continue
    if (typeof raw.url !== "string" || !raw.url) continue
    if (raw.kind !== "video" && raw.kind !== "image") continue
    const start = seconds(raw.start)
    const end = seconds(raw.end)
    if (start === null || end === null || end < start + MIN_CLIP_SECONDS)
      continue
    const size =
      typeof raw.size === "number" && Number.isFinite(raw.size)
        ? Math.round(Math.min(0.6, Math.max(0.2, raw.size)) * 100) / 100
        : 0.35
    out.push({
      id: raw.id,
      url: raw.url,
      kind: raw.kind,
      start,
      end,
      corner: (LOGO_CORNERS as readonly unknown[]).includes(raw.corner)
        ? (raw.corner as LogoCorner)
        : "bottom-right",
      size,
      shape: raw.shape === "circle" ? "circle" : "rect",
      sound: raw.kind === "video" && raw.sound === true,
    })
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * Where a picture-in-picture item goes: a box of its width (square for a
 * circle, else the media's shape) with a 4% margin, inside the platform's
 * safe area, in whole even pixels so the engine can scale to it exactly.
 */
export function pipRect(
  frame: { width: number; height: number },
  media: { width: number; height: number },
  item: Pick<PipItem, "corner" | "size" | "shape">,
  zone: { top: number; right: number; bottom: number } = {
    top: 0,
    right: 0,
    bottom: 0,
  }
): { x: number; y: number; width: number; height: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const short = Math.min(frame.width, frame.height)
  const width = even(short * item.size)
  const height =
    item.shape === "circle"
      ? width
      : even(width * (media.height / Math.max(1, media.width)))
  const margin = Math.round(short * 0.04)
  const right = frame.width * (1 - zone.right) - margin - width
  const top = Math.max(margin, frame.height * zone.top)
  const bottom = frame.height * (1 - zone.bottom) - margin - height
  return {
    x: Math.round(item.corner.endsWith("left") ? margin : right),
    y: Math.round(item.corner.startsWith("top") ? top : bottom),
    width,
    height,
  }
}

/** The items showing at film time `t`. */
export function pipsAt(items: readonly PipItem[], t: number): PipItem[] {
  return items.filter((item) => t >= item.start && t < item.end)
}
