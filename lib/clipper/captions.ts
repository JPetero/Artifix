import { isKeyword } from "./shorts"
import type { Word } from "./transcript"

/**
 * Burned-in captions as ASS subtitles (decision 13.42, spec "Styled
 * burned-in captions"): word-by-word highlight, max 2 lines of about 32
 * characters, bottom-center inside each platform's safe zone (TikTok,
 * Reels and Shorts keep the bottom ~20% and the right-side UI column clear).
 *
 * Presets:
 * - bold: the active word in the accent color with a small pop (one event
 *   per word);
 * - boxed: the same on an opaque box;
 * - karaoke: a `\kf` fill sweep through each line (one event per chunk).
 */

export const CAPTION_PRESETS = ["bold", "boxed", "karaoke"] as const
export type CaptionPreset = (typeof CAPTION_PRESETS)[number]

export const PLATFORMS = ["tiktok", "reels", "shorts"] as const
export type Platform = (typeof PLATFORMS)[number]

/** Fractions of the frame kept clear: bottom and right UI column. */
export const SAFE_ZONES: Record<
  Platform | "none",
  { bottom: number; right: number }
> = {
  tiktok: { bottom: 0.24, right: 0.14 },
  reels: { bottom: 0.22, right: 0.12 },
  shorts: { bottom: 0.2, right: 0.1 },
  none: { bottom: 0.08, right: 0.05 },
}

export const MAX_LINE_CHARS = 32
const MAX_LINES = 2
/**
 * Average Arial Bold glyph width as a share of the font size, with room for
 * the active word's 112 % pop. Lines are capped so they fit the caption box
 * (between the side margins) instead of running off the frame.
 */
const GLYPH_WIDTH = 0.62

/** Characters per line that fit `boxWidth` at `fontSize` (8…MAX_LINE_CHARS). */
export function lineCharsFor(boxWidth: number, fontSize: number): number {
  const fit = Math.floor(boxWidth / (fontSize * GLYPH_WIDTH))
  return Math.max(8, Math.min(MAX_LINE_CHARS, fit))
}
const CHUNK_GAP = 0.6

type Style = {
  size: number
  bold: boolean
  primary: string
  secondary: string
  outline: number
  borderStyle: 1 | 3
  back: string
}

/** ASS colors are &HAABBGGRR. */
const WHITE = "&H00FFFFFF"
const ACCENT = "&H004DE1FF" // #FFE14D
const BLACK = "&H00000000"
/** The accent as an override tag value (&HBBGGRR&). */
export const HIGHLIGHT = "&H4DE1FF&"
/** Key words stay green in pop captions (ASS colours are &HBBGGRR&). */
export const KEYWORD = "&H5AE07A&"

const STYLES: Record<CaptionPreset, Style> = {
  bold: {
    size: 84,
    bold: true,
    primary: WHITE,
    secondary: WHITE,
    outline: 6,
    borderStyle: 1,
    back: "&H80000000",
  },
  boxed: {
    size: 72,
    bold: true,
    primary: WHITE,
    secondary: WHITE,
    outline: 14,
    borderStyle: 3,
    back: "&H60000000",
  },
  // \kf sweeps from SecondaryColour to PrimaryColour.
  karaoke: {
    size: 80,
    bold: true,
    primary: ACCENT,
    secondary: WHITE,
    outline: 5,
    borderStyle: 1,
    back: "&H80000000",
  },
}

export type CaptionOptions = {
  /** Words of the whole source; only those inside [start, end) are used. */
  words: Word[]
  start: number
  end: number
  preset: CaptionPreset
  platform: Platform | "none"
  width: number
  height: number
  /** Edited shorts: the spoken word pops in, key words stay coloured. */
  pop?: boolean
}

export function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor((cs % 360000) / 6000)
  const s = Math.floor((cs % 6000) / 100)
  const c = cs % 100
  const two = (n: number) => String(n).padStart(2, "0")
  return `${h}:${two(m)}:${two(s)}.${two(c)}`
}

/** Override braces and backslashes cannot appear in caption text. */
const escapeText = (text: string) =>
  text.replace(/[{}]/g, "").replace(/\\/g, "/").replace(/\s+/g, " ")

type Chunk = { lines: Word[][]; start: number; end: number }

/** Clip-relative words grouped into ≤ 2 lines of ≤ `maxChars` characters. */
export function chunkWords(
  words: Word[],
  maxChars: number = MAX_LINE_CHARS
): Chunk[] {
  const chunks: Chunk[] = []
  let lines: Word[][] = [[]]
  const lineLength = (line: Word[]) =>
    line.reduce((n, w) => n + w.word.length, 0) + Math.max(0, line.length - 1)
  const flush = () => {
    const flat = lines.flat()
    if (flat.length)
      chunks.push({
        lines: lines.filter((l) => l.length),
        start: flat[0]!.start,
        end: flat[flat.length - 1]!.end,
      })
    lines = [[]]
  }
  let previous: Word | undefined
  for (const w of words) {
    if (previous && w.start - previous.end > CHUNK_GAP) flush()
    let line = lines[lines.length - 1]!
    if (line.length && lineLength(line) + 1 + w.word.length > maxChars) {
      if (lines.length >= MAX_LINES) flush()
      else lines.push([])
      line = lines[lines.length - 1]!
    }
    line.push(w)
    previous = w
  }
  flush()
  // Hold each chunk until the next one starts (when close), never overlap.
  for (let i = 0; i < chunks.length; i++) {
    const next = chunks[i + 1]
    const held = chunks[i]!.end + 0.3
    chunks[i]!.end = next ? Math.min(held, next.start) : held
  }
  return chunks
}

function dialogue(start: number, end: number, text: string): string {
  return `Dialogue: 0,${assTime(start)},${assTime(end)},Caption,,0,0,0,,${text}`
}

export function buildAss(options: CaptionOptions): string {
  const { width, height, preset } = options
  const style = STYLES[preset]
  const scale = height / 1920
  const zone = SAFE_ZONES[options.platform]
  const marginV = Math.round(height * zone.bottom)
  const marginR = Math.round(width * zone.right)
  const marginL = Math.round(width * 0.06)
  const fontSize = Math.round(style.size * scale)
  const maxChars = lineCharsFor(width - marginL - marginR, fontSize)
  const duration = options.end - options.start
  const words = options.words
    .filter((w) => w.end > options.start && w.start < options.end)
    .map((w) => ({
      word: escapeText(w.word),
      start: Math.max(0, w.start - options.start),
      end: Math.min(duration, w.end - options.start),
    }))
    .filter((w) => w.word)

  const events: string[] = []
  for (const chunk of chunkWords(words, maxChars)) {
    const end = Math.min(chunk.end, duration)
    if (preset === "karaoke") {
      const flat = chunk.lines.flat()
      const text = chunk.lines
        .map((line) =>
          line
            .map((w) => {
              const i = flat.indexOf(w)
              const until = flat[i + 1]?.start ?? w.end
              const cs = Math.max(1, Math.round((until - w.start) * 100))
              return `{\\kf${cs}}${w.word}`
            })
            .join(" ")
        )
        .join("\\N")
      events.push(dialogue(chunk.start, end, text))
      continue
    }
    const flat = chunk.lines.flat()
    flat.forEach((active, i) => {
      const from = i === 0 ? chunk.start : active.start
      const to = i === flat.length - 1 ? end : flat[i + 1]!.start
      const text = chunk.lines
        .map((line) =>
          line
            .map((w) =>
              w === active
                ? options.pop
                  ? // The spoken word pops: 80 % → 115 % in 90 ms.
                    `{\\c${HIGHLIGHT}\\fscx80\\fscy80\\t(0,90,\\fscx115\\fscy115)}${w.word}{\\r}`
                  : `{\\c${HIGHLIGHT}\\fscx112\\fscy112}${w.word}{\\r}`
                : options.pop && isKeyword(w.word)
                  ? `{\\c${KEYWORD}}${w.word}{\\r}`
                  : w.word
            )
            .join(" ")
        )
        .join("\\N")
      events.push(dialogue(from, to, text))
    })
  }

  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Caption,Arial,${fontSize},${style.primary},${style.secondary},${BLACK},${style.back},${style.bold ? -1 : 0},0,0,0,100,100,0,0,${style.borderStyle},${Math.round(style.outline * scale)},0,2,${marginL},${marginR},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\n")
}
