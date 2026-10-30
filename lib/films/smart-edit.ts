import { chunkWords } from "@/lib/clipper/captions"
import type { Word } from "@/lib/clipper/transcript"

import {
  layoutTimeline,
  MIN_CLIP_SECONDS,
  TEXT_MAX,
  type Placed,
  type TextOverlay,
  type TimelineClip,
} from "./timeline"

/**
 * One-click edits for the Video Studio (decision 13.94, Phase D of
 * docs/specs/video-editor.md): captions written from the narration lines
 * and timed to the voice, and beat detection that trims clips so cuts land
 * on the music's beats. Pure and free: no model, no credits, runs in any
 * browser.
 */

/** The longest caption line, in characters (two short lines on a phone). */
export const CAPTION_CHARS = 42

/** Splits a line into caption-sized phrases, at sentence and comma breaks first. */
export function captionPhrases(text: string, max = CAPTION_CHARS): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean)
  const phrases: string[] = []
  let current = ""
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (next.length > max && current) {
      phrases.push(current)
      current = word
    } else current = next
    // Close a phrase at the end of a sentence or a clause once it has body.
    if (
      /[.!?]$/.test(word) ||
      (/[,;:]$/.test(word) && current.length > max / 2)
    ) {
      phrases.push(current)
      current = ""
    }
  }
  if (current) phrases.push(current)
  return phrases
}

/**
 * Captions for every narrated clip: the line split into phrases, each shown
 * for a share of the voice's length proportional to its characters, from
 * the clip's start. `lineLengths` are the narration audio lengths in
 * seconds; clips without one are skipped.
 */
export function captionsFromNarration(
  placed: readonly Placed[],
  clips: readonly (TimelineClip & { narration: string })[],
  lineLengths: Readonly<Record<string, number>>,
  makeId: () => string,
  style: "caption" | "words" = "caption"
): TextOverlay[] {
  const byId = new Map(clips.map((clip) => [clip.id, clip]))
  const out: TextOverlay[] = []
  for (const p of placed) {
    const clip = byId.get(p.id)
    const length = lineLengths[p.id]
    if (!clip?.narration || !length || length <= 0) continue
    const phrases = captionPhrases(clip.narration)
    const chars = phrases.reduce((sum, phrase) => sum + phrase.length, 0)
    let at = p.start
    for (const phrase of phrases) {
      const span = (length * phrase.length) / chars
      out.push({
        id: makeId(),
        text: phrase,
        start: round(at),
        end: round(at + span),
        position: "bottom",
        style,
      })
      at += span
    }
  }
  return out
}

/**
 * Replaces the captions that fall inside narrated stretches with fresh
 * ones; titles, labels and captions elsewhere stay.
 */
export function mergeCaptions(
  existing: readonly TextOverlay[],
  fresh: readonly TextOverlay[]
): TextOverlay[] {
  const covered = (text: TextOverlay) =>
    (text.style === "caption" || text.style === "words") &&
    fresh.some((f) => text.start < f.end && f.start < text.end)
  return [...existing.filter((text) => !covered(text)), ...fresh].sort(
    (a, b) => a.start - b.start
  )
}

// beats -----------------------------------------------------------------------

const FRAME = 1024
const HOP = 512
/** Beats closer than this are one beat (240 BPM). */
const MIN_BEAT_GAP = 0.25

/**
 * Beat times (seconds) in mono samples: spectral-free onset detection on
 * the rise of short-time energy, with a local adaptive threshold (mean +
 * 1.5 standard deviations over ~1.5 s) and a minimum gap. Good enough for
 * music with a clear pulse, which is what cutting to the beat needs.
 */
export function detectBeats(
  samples: Float32Array,
  sampleRate: number
): number[] {
  const frames = Math.floor((samples.length - FRAME) / HOP) + 1
  if (frames < 3) return []
  const energy = new Float64Array(frames)
  for (let f = 0; f < frames; f++) {
    let sum = 0
    const start = f * HOP
    for (let i = 0; i < FRAME; i++) sum += samples[start + i]! ** 2
    energy[f] = Math.sqrt(sum / FRAME)
  }
  const flux = new Float64Array(frames)
  for (let f = 1; f < frames; f++)
    flux[f] = Math.max(0, energy[f]! - energy[f - 1]!)
  const window = Math.max(4, Math.round((1.5 * sampleRate) / HOP / 2))
  const beats: number[] = []
  let last = -Infinity
  for (let f = 1; f < frames - 1; f++) {
    const from = Math.max(0, f - window)
    const to = Math.min(frames, f + window + 1)
    let mean = 0
    for (let i = from; i < to; i++) mean += flux[i]!
    mean /= to - from
    let variance = 0
    for (let i = from; i < to; i++) variance += (flux[i]! - mean) ** 2
    const deviation = Math.sqrt(variance / (to - from))
    const value = flux[f]!
    const peak = value >= flux[f - 1]! && value > flux[f + 1]!
    if (!peak || value <= mean + 1.5 * deviation || value <= 1e-4) continue
    const time = (f * HOP + FRAME / 2) / sampleRate
    if (time - last < MIN_BEAT_GAP) continue
    beats.push(round(time))
    last = time
  }
  return beats
}

/**
 * Beats per minute from beat times, or null: the mean of the steady gaps
 * (within 25 % of the median), which cancels the analysis-step rounding a
 * single median gap would keep.
 */
export function tempoOf(beats: readonly number[]): number | null {
  if (beats.length < 4) return null
  const gaps = beats.slice(1).map((beat, i) => beat - beats[i]!)
  const sorted = [...gaps].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]!
  const steady = gaps.filter((gap) => Math.abs(gap - median) <= median / 4)
  const mean = steady.reduce((sum, gap) => sum + gap, 0) / steady.length
  return mean > 0 ? Math.round(60 / mean) : null
}

/**
 * Trims each clip (but the last) so its end lands on the nearest beat
 * within `reach` seconds, never shorter than MIN_CLIP_SECONDS and never
 * past its video. Clips are fitted in order, since each change moves the
 * ones after it. `lengths` are the real video lengths where known.
 */
export function fitToBeats<T extends TimelineClip>(
  clips: readonly T[],
  beats: readonly number[],
  lengths: Readonly<Record<string, number>> = {},
  reach = 1
): T[] {
  const out = [...clips]
  for (let i = 0; i < out.length - 1; i++) {
    const { placed } = layoutTimeline(out, lengths)
    const p = placed[i]!
    const clip = out[i]!
    const videoEnd = lengths[clip.id] ?? clip.duration
    const minEnd = p.start + MIN_CLIP_SECONDS
    // Film time is video time over the clip's speed (13.119).
    const maxEnd = p.start + (videoEnd - p.sourceStart) / p.speed
    let best: number | null = null
    for (const beat of beats) {
      if (beat < minEnd || beat > maxEnd) continue
      if (Math.abs(beat - p.end) > reach) continue
      if (best === null || Math.abs(beat - p.end) < Math.abs(best - p.end))
        best = beat
    }
    if (best === null) continue
    out[i] = {
      ...clip,
      trimEnd: round(p.sourceStart + (best - p.start) * p.speed),
    }
  }
  return out
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * A waveform outline: the peak level (0–1) in each of `buckets` equal
 * slices of the samples, for drawing the music lane.
 */
export function waveformPeaks(
  samples: Float32Array,
  buckets: number
): number[] {
  if (buckets <= 0 || samples.length === 0) return []
  const size = samples.length / buckets
  const peaks: number[] = []
  let loudest = 0
  for (let b = 0; b < buckets; b++) {
    let peak = 0
    const from = Math.floor(b * size)
    const to = Math.min(samples.length, Math.floor((b + 1) * size))
    for (let i = from; i < to; i++) {
      const v = Math.abs(samples[i]!)
      if (v > peak) peak = v
    }
    peaks.push(peak)
    if (peak > loudest) loudest = peak
  }
  return loudest > 0
    ? peaks.map((peak) => Math.round((peak / loudest) * 1000) / 1000)
    : peaks
}

// captions from speech (decision 13.117) ---------------------------------------

/**
 * Captions from what is said in the clips: each clip's words (times in its
 * own video, from the engine's speech to text) inside its trimmed part,
 * moved to film time and grouped like the clipper's captions (one or two
 * short lines, a new caption at each pause), then held until the next one
 * and kept inside the clip.
 */
export function captionsFromSpeech(
  placed: readonly Placed[],
  words: Readonly<Record<string, readonly Word[]>>,
  makeId: () => string,
  style: "caption" | "words" = "words"
): TextOverlay[] {
  const out: TextOverlay[] = []
  for (const p of placed) {
    const inside = (words[p.id] ?? [])
      .filter((w) => w.start >= p.sourceStart && w.end <= p.sourceEnd + 0.05)
      .map((w) => ({
        // Video time to film time: over the clip's speed (13.119).
        start: round(p.start + (w.start - p.sourceStart) / p.speed),
        end: round(
          p.start + (Math.min(w.end, p.sourceEnd) - p.sourceStart) / p.speed
        ),
        word: w.word,
      }))
    for (const chunk of chunkWords(inside)) {
      const end = Math.min(p.end, chunk.end)
      if (end - chunk.start < 0.2) continue
      out.push({
        id: makeId(),
        text: chunk.lines
          .map((line) => line.map((w) => w.word).join(" "))
          .join(" ")
          .slice(0, TEXT_MAX),
        start: round(chunk.start),
        end: round(end),
        position: "bottom",
        style,
      })
    }
  }
  return out
}

// caption style presets (decision 13.131) --------------------------------------

export type CaptionPreset = {
  id: string
  name: string
  does: string
  look: Pick<TextOverlay, "style" | "color" | "font" | "animation">
}

/** One-click looks for every caption of a film. */
export const CAPTION_PRESETS: readonly CaptionPreset[] = [
  {
    id: "tiktok",
    name: "TikTok bold",
    does: "Word by word, bold condensed, pops in",
    look: { style: "words", font: "condensed", animation: "pop" },
  },
  {
    id: "karaoke",
    name: "Karaoke",
    does: "Word by word in yellow, rounded",
    look: { style: "words", color: "yellow", font: "rounded" },
  },
  {
    id: "cinematic",
    name: "Cinematic",
    does: "Classic subtitles that fade in and out",
    look: { style: "caption", font: "serif", animation: "fade" },
  },
  {
    id: "news",
    name: "News",
    does: "Boxed labels that rise in",
    look: { style: "label", animation: "rise" },
  },
  {
    id: "minimal",
    name: "Minimal",
    does: "Plain white subtitles",
    look: { style: "caption" },
  },
]

/**
 * Every caption (the plain, word-by-word and label looks) in the preset's
 * look; titles keep theirs. Unset fields go back to their defaults.
 */
export function applyCaptionPreset(
  texts: readonly TextOverlay[],
  preset: CaptionPreset
): TextOverlay[] {
  return texts.map((text) => {
    if (text.style === "title") return text
    const { color: _c, font: _f, animation: _a, ...rest } = text
    void _c
    void _f
    void _a
    return {
      ...rest,
      style: preset.look.style,
      ...(preset.look.color ? { color: preset.look.color } : {}),
      ...(preset.look.font ? { font: preset.look.font } : {}),
      ...(preset.look.animation ? { animation: preset.look.animation } : {}),
    }
  })
}

// title cards (decision 13.139) -------------------------------------------------

export const TITLE_CARD_SECONDS = 3

/** Title card backgrounds: a flat colour or a two-colour gradient. */
export const TITLE_CARD_BACKGROUNDS = {
  black: { from: "#0b0b0f", to: "#1c1c26", text: "white" },
  white: { from: "#ffffff", to: "#eceff3", text: "black" },
  night: { from: "#0f1a3d", to: "#3b1a5c", text: "white" },
  sunset: { from: "#ff7a45", to: "#d63384", text: "white" },
} as const
export type TitleCardBackground = keyof typeof TITLE_CARD_BACKGROUNDS

/**
 * A film with a title card added at its start or end: the card's clip,
 * and its title as a caption over the card. At the start everything after
 * moves later by the card's length (captions and picture in picture keep
 * their place against the clips); `total` is the film's length before.
 */
export function withTitleCard<
  F extends {
    clips: C[]
    texts: TextOverlay[]
    pip?: { start: number; end: number }[]
  },
  C,
>(
  film: F,
  card: { clip: C; title: TextOverlay },
  at: "start" | "end",
  total: number
): F {
  const length = TITLE_CARD_SECONDS
  if (at === "end")
    return {
      ...film,
      clips: [...film.clips, card.clip],
      texts: [
        ...film.texts,
        { ...card.title, start: round(total), end: round(total + length) },
      ],
    }
  const later = <T extends { start: number; end: number }>(item: T): T => ({
    ...item,
    start: round(item.start + length),
    end: round(item.end + length),
  })
  return {
    ...film,
    clips: [card.clip, ...film.clips],
    texts: [{ ...card.title, start: 0, end: length }, ...film.texts.map(later)],
    ...(film.pip ? { pip: film.pip.map(later) } : {}),
  }
}
