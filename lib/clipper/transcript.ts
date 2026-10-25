import { z } from "zod"

/**
 * The transcript from scripts/clipper/transcribe.py (faster-whisper with
 * word timestamps and the VAD filter), plus sentence segmentation.
 */

export type Word = { start: number; end: number; word: string }

export type Transcript = {
  language: string
  duration: number
  words: Word[]
  /** RMS loudness per second, 0..1 (optional energy cue). */
  energy: number[]
}

export type Sentence = {
  start: number
  end: number
  text: string
  /** Index of the first and one past the last word. */
  from: number
  to: number
}

const WhisperOutput = z.object({
  language: z.string().default("unknown"),
  duration: z.number().nonnegative(),
  words: z.array(
    z.object({
      start: z.number().nonnegative(),
      end: z.number().nonnegative(),
      word: z.string(),
    })
  ),
  energy: z.array(z.number()).default([]),
})

/** Parses the helper's stdout. Throws with a short message when malformed. */
export function parseWhisperOutput(stdout: string): Transcript {
  let raw: unknown
  try {
    raw = JSON.parse(stdout.trim().split(/\r?\n/).pop() ?? "")
  } catch {
    throw new Error("The transcription helper did not print JSON.")
  }
  const parsed = WhisperOutput.safeParse(raw)
  if (!parsed.success)
    throw new Error("The transcription helper printed an unexpected shape.")
  const words = parsed.data.words
    .map((w) => ({
      start: round(w.start),
      end: round(Math.max(w.start, w.end)),
      word: w.word.trim(),
    }))
    .filter((w) => w.word)
    .sort((a, b) => a.start - b.start)
  return { ...parsed.data, words }
}

export const round = (n: number) => Math.round(n * 100) / 100

/** Sentences: ends at . ? ! or a pause over 0.8 s, capped at 40 words. */
export function toSentences(words: Word[]): Sentence[] {
  const out: Sentence[] = []
  let from = 0
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    const next = words[i + 1]
    const ends =
      /[.?!…]["')\]]?$/.test(w.word) ||
      !next ||
      next.start - w.end > 0.8 ||
      i - from >= 39
    if (!ends) continue
    const slice = words.slice(from, i + 1)
    out.push({
      start: slice[0]!.start,
      end: w.end,
      text: slice.map((s) => s.word).join(" "),
      from,
      to: i + 1,
    })
    from = i + 1
  }
  return out
}
