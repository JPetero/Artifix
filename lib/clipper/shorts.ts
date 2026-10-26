import type { Encoder } from "./ffmpeg-args"
import type { Word } from "./transcript"
import { toSentences } from "./transcript"

/**
 * The short-form editor (decision 13.56): turns a planned clip into an
 * edited short for clipping campaigns, at $0 on the owner's PC. The editing
 * recipe lives here instead of in an AI agent:
 * - hook first: the most gripping line of the clip plays first (a cold open),
 * - jump cuts: pauses longer than `maxGap` are removed,
 * - punch-ins: every other cut zooms in a little, so the picture keeps moving,
 * - layout: the whole frame over a blurred copy ("blur", the usual gaming
 *   short look, nobody gets cut off) or a centre 9:16 crop ("crop"),
 * - a title at the top, word captions retimed to the edit, a progress bar,
 *   and loudness at -14 LUFS (what TikTok, Reels and Shorts expect).
 * Pure functions, so plans and ffmpeg arguments are testable without ffmpeg.
 */

export type ShortLayout = "blur" | "crop"

export type Segment = { start: number; end: number; role: "hook" | "body" }

export type ShortPlan = {
  segments: Segment[]
  /** Length of the edited short in seconds. */
  duration: number
  hook: string | null
}

export type ShortOptions = {
  /** Pauses longer than this (s) are cut out. */
  maxGap: number
  /** Kept around each spoken run (s), so words are not clipped. */
  pad: number
  hook: boolean
}

export const SHORT_DEFAULTS: ShortOptions = {
  maxGap: 0.45,
  pad: 0.12,
  hook: true,
}

const HOOK_WORDS =
  /\b(wait|what|why|how|never|insane|crazy|unbelievable|best|worst|secret|truth|look|watch|oh|damn|shit|no way|seriously|really)\b/i

/** Scores a sentence as an opening line: questions, punch words, 1.2–5 s. */
export function hookScore(text: string, seconds: number): number {
  let score = 0
  if (/[?!]/.test(text)) score += 3
  if (HOOK_WORDS.test(text)) score += 2
  if (seconds >= 1.2 && seconds <= 5) score += 2
  else if (seconds > 7 || seconds < 0.6) score -= 3
  return score
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function planShort(
  words: Word[],
  clip: { start: number; end: number },
  options: ShortOptions = SHORT_DEFAULTS
): ShortPlan {
  const inside = words.filter((w) => w.start >= clip.start && w.end <= clip.end)
  if (!inside.length)
    return {
      segments: [{ start: clip.start, end: clip.end, role: "body" }],
      duration: r2(clip.end - clip.start),
      hook: null,
    }

  // Spoken runs: split wherever the pause is longer than maxGap.
  const runs: { start: number; end: number }[] = []
  let run = { start: inside[0]!.start, end: inside[0]!.end }
  for (const word of inside.slice(1)) {
    if (word.start - run.end > options.maxGap) {
      runs.push(run)
      run = { start: word.start, end: word.end }
    } else run.end = word.end
  }
  runs.push(run)
  const body: Segment[] = runs.map((r) => ({
    start: r2(Math.max(clip.start, r.start - options.pad)),
    end: r2(Math.min(clip.end, r.end + options.pad)),
    role: "body",
  }))

  let hook: Segment | null = null
  let hookText: string | null = null
  if (options.hook) {
    const sentences = toSentences(inside)
    let best = -Infinity
    for (const [index, s] of sentences.entries()) {
      // The opening line already opens the clip; a hook must come later.
      if (index === 0) continue
      const score = hookScore(s.text, s.end - s.start)
      if (score > best && score >= 4) {
        best = score
        hook = {
          start: r2(Math.max(clip.start, s.start - options.pad)),
          end: r2(Math.min(clip.end, s.end + options.pad)),
          role: "hook",
        }
        hookText = s.text
      }
    }
  }
  const segments = hook ? [hook, ...body] : body
  return {
    segments,
    duration: r2(segments.reduce((sum, s) => sum + (s.end - s.start), 0)),
    hook: hookText,
  }
}

/** The clip's words on the edited timeline (a hook line appears twice). */
export function retimeWords(words: Word[], segments: Segment[]): Word[] {
  const out: Word[] = []
  let offset = 0
  for (const segment of segments) {
    for (const w of words)
      if (w.start >= segment.start && w.end <= segment.end)
        out.push({
          word: w.word,
          start: r2(offset + w.start - segment.start),
          end: r2(offset + w.end - segment.start),
        })
    offset += segment.end - segment.start
  }
  return out
}

export type ShortArgsInput = {
  input: string
  output: string
  segments: Segment[]
  duration: number
  layout: ShortLayout
  /** ASS file in the working directory (retimed words), or null. */
  subtitles: string | null
  /** Title text file and font file in the working directory, or null. */
  title: { textFile: string; fontFile: string } | null
  hasAudio: boolean
  fps: number
  /** Source frame size: every segment is scaled to one exact size. */
  source: { width: number; height: number }
  encoder?: Encoder
}

/** 1920 px wide (or 1920 tall for portrait sources), even sides. */
export function workFrame(source: { width: number; height: number }): {
  w: number
  h: number
} {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  return source.width >= source.height
    ? { w: 1920, h: even((1920 * source.height) / source.width) }
    : { w: even((1920 * source.width) / source.height), h: 1920 }
}

/** Zoom per segment: the hook and every other cut punch in. */
export function zoomFor(index: number, role: Segment["role"]): number {
  if (role === "hook") return 1.15
  return index % 2 === 1 ? 1.1 : 1
}

const sec = (n: number) => n.toFixed(3)

export function buildShortArgs(o: ShortArgsInput): string[] {
  const n = o.segments.length
  const fps = Math.min(60, Math.max(24, Math.round(o.fps || 30)))
  const frame = workFrame(o.source)
  const parts: string[] = [
    `[0:v]split=${n}${o.segments.map((_, i) => `[vs${i}]`).join("")}`,
  ]
  if (o.hasAudio)
    parts.push(
      `[0:a]asplit=${n}${o.segments.map((_, i) => `[as${i}]`).join("")}`
    )
  for (const [i, s] of o.segments.entries()) {
    const z = zoomFor(i, s.role)
    const len = s.end - s.start
    parts.push(
      `[vs${i}]trim=start=${sec(s.start)}:end=${sec(s.end)},setpts=PTS-STARTPTS,` +
        `scale=${frame.w}:${frame.h}:flags=lanczos,` +
        (z > 1
          ? `crop=trunc(iw/${z}/2)*2:trunc(ih/${z}/2)*2,scale=${frame.w}:${frame.h}:flags=lanczos,`
          : "") +
        `setsar=1,fps=${fps}[v${i}]`
    )
    if (o.hasAudio)
      parts.push(
        `[as${i}]atrim=start=${sec(s.start)}:end=${sec(s.end)},asetpts=PTS-STARTPTS,` +
          `afade=t=in:d=0.03,afade=t=out:st=${sec(Math.max(0, len - 0.03))}:d=0.03[a${i}]`
      )
  }
  parts.push(
    `${o.segments.map((_, i) => (o.hasAudio ? `[v${i}][a${i}]` : `[v${i}]`)).join("")}` +
      `concat=n=${n}:v=1:a=${o.hasAudio ? 1 : 0}[vc]${o.hasAudio ? "[ac]" : ""}`
  )
  if (o.layout === "blur")
    parts.push(
      "[vc]split[bgs][fgs]",
      "[bgs]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2,eq=brightness=-0.1[bg]",
      "[fgs]scale=1080:-2:flags=lanczos[fg]",
      "[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[lay]"
    )
  else
    parts.push(
      "[vc]crop=w=min(iw\\,ih*9/16):h=min(ih\\,iw*16/9),scale=1080:1920:flags=lanczos,setsar=1[lay]"
    )
  let last = "lay"
  if (o.title) {
    parts.push(
      `[${last}]drawtext=fontfile=${o.title.fontFile}:textfile=${o.title.textFile}:` +
        "fontcolor=white:fontsize=62:line_spacing=12:box=1:boxcolor=black@0.6:boxborderw=26:" +
        "x=(w-text_w)/2:y=h*0.16[ttl]"
    )
    last = "ttl"
  }
  if (o.subtitles) {
    parts.push(`[${last}]subtitles=${o.subtitles}[cap]`)
    last = "cap"
  }
  // Progress bar: a 12 px strip sliding in from the left over the duration.
  parts.push(
    `[${last}][1:v]overlay=x='-w+w*t/${sec(o.duration)}':y=H-12:shortest=1[vout]`
  )
  if (o.hasAudio) parts.push("[ac]loudnorm=I=-14:TP=-1.5:LRA=11[aout]")

  const encoder =
    o.encoder === "h264_nvenc"
      ? ["-c:v", "h264_nvenc", "-preset", "p6", "-cq", "19", "-b:v", "0"]
      : ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]
  return [
    "-hide_banner",
    "-y",
    "-i",
    o.input,
    "-f",
    "lavfi",
    "-i",
    `color=c=0xFFE14D:s=1080x12:r=${fps}`,
    "-filter_complex",
    parts.join(";"),
    "-map",
    "[vout]",
    ...(o.hasAudio
      ? ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
      : ["-an"]),
    ...encoder,
    "-pix_fmt",
    "yuv420p",
    "-t",
    sec(o.duration),
    "-movflags",
    "+faststart",
    o.output,
  ]
}

/** Title text for the top of the short: upper case, at most 2 lines. */
export function shortTitle(title: string, maxLine = 22): string {
  const words = title.replace(/\s+/g, " ").trim().toUpperCase().split(" ")
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    if ((line + " " + word).trim().length > maxLine && line) {
      lines.push(line)
      line = word
      if (lines.length === 2) break
    } else line = (line + " " + word).trim()
  }
  if (lines.length < 2 && line) lines.push(line)
  return lines.slice(0, 2).join("\n")
}
