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

/** The planned clip that stands for the whole-video "best moments" short. */
export const BEST_CLIP_ID = "best"

/**
 * Editing tones (13.57): transitions, effects, colour grade, zoom strength
 * and the music mood that fit together. FFmpeg filters only.
 */
export const TONES = {
  hype: {
    transition: { kind: "smoothleft", seconds: 0.25 },
    flash: true,
    grade: "eq=saturation=1.3:contrast=1.08",
    punch: 1.12,
    music: "hype",
  },
  funny: {
    transition: null,
    flash: false,
    grade: "eq=saturation=1.15",
    punch: 1.22,
    music: "funny",
  },
  emotional: {
    transition: { kind: "fade", seconds: 0.5 },
    flash: false,
    grade: "eq=saturation=0.75:contrast=1.04,vignette=PI/4",
    punch: 1.04,
    music: "emotional",
  },
  cinematic: {
    transition: { kind: "fadeblack", seconds: 0.4 },
    flash: false,
    grade: "eq=contrast=1.08:saturation=0.95,vignette=PI/5",
    punch: 1.08,
    music: "cinematic",
  },
} as const

export type Tone = keyof typeof TONES
export const TONE_IDS = Object.keys(TONES) as Tone[]

/** A tone for a moment: laughs → funny, loud/fast → hype, quiet → emotional. */
export function toneFor(
  words: Word[],
  energy: number[],
  seconds: number
): Tone {
  const text = words.map((w) => w.word.toLowerCase()).join(" ")
  if (/\b(haha+|lol|lmao|hehe)\b/.test(text)) return "funny"
  const avg = energy.length
    ? energy.reduce((a, b) => a + b, 0) / energy.length
    : 0
  const pace = words.length / Math.max(1, seconds)
  if (avg > 0.3 || pace > 3) return "hype"
  if (avg < 0.12 && pace < 1.6) return "emotional"
  return "cinematic"
}

/** Cross-transition overlap that fits every segment (0 for hard cuts). */
export function overlapFor(segments: Segment[], tone: Tone): number {
  const t = TONES[tone].transition
  if (!t || segments.length < 2) return 0
  const shortest = Math.min(...segments.map((s) => s.end - s.start))
  return Math.max(0, Math.min(t.seconds, shortest / 2 - 0.01))
}

/** Length of the finished short once transitions overlap the cuts. */
export function editedDuration(segments: Segment[], overlap: number): number {
  const sum = segments.reduce((a, s) => a + (s.end - s.start), 0)
  return r2(sum - overlap * Math.max(0, segments.length - 1))
}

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

/**
 * The "best moments" short (13.57): for videos without one clear highlight.
 * Scores every sentence (hook score, loudness, density) and every loud
 * stretch without speech (gunfire, explosions, crowd), keeps the best
 * non-overlapping moments until about `target` seconds, plays them in story
 * order, and opens on the strongest line.
 */
export function planBestOf(
  words: Word[],
  energy: number[],
  duration: number,
  target = 60,
  pad = 0.15,
  /** Seconds a transition takes off each cut (the hype overlap). */
  perCut = 0.25
): ShortPlan {
  const loudness = (start: number, end: number) => {
    const from = Math.max(0, Math.floor(start))
    const slice = energy.slice(from, Math.max(from + 1, Math.ceil(end)))
    return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : 0
  }
  type Moment = {
    start: number
    end: number
    score: number
    text: string | null
  }
  const moments: Moment[] = []
  for (const s of toSentences(words)) {
    const len = s.end - s.start
    if (len < 0.8 || len > 12) continue
    moments.push({
      start: Math.max(0, s.start - pad),
      end: Math.min(duration, s.end + pad),
      score:
        hookScore(s.text, len) +
        loudness(s.start, s.end) * 6 +
        Math.min(3, (s.to - s.from) / 4),
      text: s.text,
    })
  }
  // Loud seconds with nobody talking: 4 s action beats around the peak.
  const sorted = [...energy].sort((a, b) => a - b)
  const p85 = sorted[Math.floor(sorted.length * 0.85)] ?? 1
  const spoken = (t: number) =>
    words.some((w) => w.end > t - 1 && w.start < t + 1)
  for (const [t, e] of energy.entries())
    if (e >= p85 && e > 0.2 && !spoken(t + 0.5))
      moments.push({
        start: Math.max(0, t - 1.5),
        end: Math.min(duration, t + 2.5),
        score: 3 + e * 6,
        text: null,
      })

  const chosen: Moment[] = []
  let total = 0
  for (const m of moments.sort((a, b) => b.score - a.score)) {
    if (total >= target) break
    if (chosen.some((c) => m.start < c.end + 0.3 && m.end > c.start - 0.3))
      continue
    chosen.push(m)
    total += m.end - m.start - perCut
  }
  // Not enough strong moments for `target` s: fill with the next loudest
  // 3 s stretches (action without talking), still in story order.
  if (total < target * 0.9) {
    const byLoudness = [...energy.entries()].sort((a, b) => b[1] - a[1])
    for (const [t, e] of byLoudness) {
      if (total >= target * 0.95 || e <= 0) break
      const m: Moment = {
        start: Math.max(0, t - 1),
        end: Math.min(duration, t + 2),
        score: e,
        text: null,
      }
      if (m.end - m.start < 2) continue
      if (chosen.some((c) => m.start < c.end + 0.3 && m.end > c.start - 0.3))
        continue
      chosen.push(m)
      total += m.end - m.start - perCut
    }
  }
  if (!chosen.length)
    return {
      segments: [
        { start: 0, end: r2(Math.min(duration, target)), role: "body" },
      ],
      duration: r2(Math.min(duration, target)),
      hook: null,
    }
  const best = chosen.find((c) => c.text) ?? chosen[0]!
  const story = chosen
    .filter((c) => c !== best)
    .sort((a, b) => a.start - b.start)
  const segments: Segment[] = [
    { start: r2(best.start), end: r2(best.end), role: "hook" },
    ...story.map((c) => ({
      start: r2(c.start),
      end: r2(c.end),
      role: "body" as const,
    })),
  ]
  return {
    segments,
    duration: r2(segments.reduce((sum, s) => sum + (s.end - s.start), 0)),
    hook: best.text,
  }
}

/** The clip's words on the edited timeline (a hook line appears twice). */
export function retimeWords(
  words: Word[],
  segments: Segment[],
  /** Seconds each transition overlaps the next segment (overlapFor). */
  overlap = 0
): Word[] {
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
    offset += segment.end - segment.start - overlap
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
  /** Transitions, effects and grade (13.57); none keeps plain cuts. */
  tone?: Tone
  /** Background music file and its level (0..1), or none. */
  music?: { file: string; volume: number } | null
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
export function zoomFor(
  index: number,
  role: Segment["role"],
  punch = 1.1
): number {
  if (role === "hook") return Math.round((punch + 0.05) * 100) / 100
  return index % 2 === 1 ? punch : 1
}

const sec = (n: number) => n.toFixed(3)

export function buildShortArgs(o: ShortArgsInput): string[] {
  const n = o.segments.length
  const fps = Math.min(60, Math.max(24, Math.round(o.fps || 30)))
  const frame = workFrame(o.source)
  // Each segment is its own input, seeked with -ss/-t: ffmpeg decodes only
  // those seconds, and transitions never buffer the whole source in RAM
  // (a split of one 4K60 decode ran out of memory). Then the progress bar
  // (input n) and the music (input n + 1).
  const parts: string[] = []
  const bar = n
  const musicInput = n + 1
  const tone = o.tone ? TONES[o.tone] : null
  const overlap = o.tone ? overlapFor(o.segments, o.tone) : 0
  for (const [i, s] of o.segments.entries()) {
    const z = zoomFor(i, s.role, tone?.punch)
    const len = s.end - s.start
    parts.push(
      `[${i}:v]setpts=PTS-STARTPTS,` +
        `scale=${frame.w}:${frame.h}:flags=lanczos,` +
        (z > 1
          ? `crop=trunc(iw/${z}/2)*2:trunc(ih/${z}/2)*2,scale=${frame.w}:${frame.h}:flags=lanczos,`
          : "") +
        `setsar=1,fps=${fps},format=yuv420p` +
        // Impact flash: each cut after the first opens on a white flash.
        (tone?.flash && i > 0 ? ",fade=t=in:st=0:d=0.12:color=white" : "") +
        `[v${i}]`
    )
    if (o.hasAudio)
      parts.push(
        `[${i}:a]asetpts=PTS-STARTPTS,` +
          `afade=t=in:d=0.03,afade=t=out:st=${sec(Math.max(0, len - 0.03))}:d=0.03[a${i}]`
      )
  }
  if (overlap > 0 && tone?.transition) {
    // Transitions: chained xfade (video) and acrossfade (audio); each one
    // starts `overlap` seconds before the previous segment ends.
    let offset = 0
    let video = "v0"
    let audio = "a0"
    for (let i = 1; i < n; i++) {
      const prev = o.segments[i - 1]!
      offset += prev.end - prev.start - overlap
      const vOut = i === n - 1 ? "vc" : `x${i}`
      parts.push(
        `[${video}][v${i}]xfade=transition=${tone.transition.kind}:duration=${sec(overlap)}:offset=${sec(offset)}[${vOut}]`
      )
      video = vOut
      if (o.hasAudio) {
        const aOut = i === n - 1 ? "ac" : `y${i}`
        parts.push(`[${audio}][a${i}]acrossfade=d=${sec(overlap)}[${aOut}]`)
        audio = aOut
      }
    }
  } else
    parts.push(
      `${o.segments.map((_, i) => (o.hasAudio ? `[v${i}][a${i}]` : `[v${i}]`)).join("")}` +
        `concat=n=${n}:v=1:a=${o.hasAudio ? 1 : 0}[vc]${o.hasAudio ? "[ac]" : ""}`
    )
  if (tone) parts.push(`[vc]${tone.grade}[vg]`)
  const graded = tone ? "vg" : "vc"
  if (o.layout === "blur")
    parts.push(
      `[${graded}]split[bgs][fgs]`,
      "[bgs]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2,eq=brightness=-0.1[bg]",
      "[fgs]scale=1080:-2:flags=lanczos[fg]",
      "[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[lay]"
    )
  else
    parts.push(
      `[${graded}]crop=w=min(iw\\,ih*9/16):h=min(ih\\,iw*16/9),scale=1080:1920:flags=lanczos,setsar=1[lay]`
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
    `[${last}][${bar}:v]overlay=x='-w+w*t/${sec(o.duration)}':y=H-12:shortest=1[vout]`
  )
  // Music (13.57): a looped bed at `volume`, faded in and out, ducked
  // under the voice by a sidechain compressor, then the whole mix to -14 LUFS.
  const loud = "loudnorm=I=-14:TP=-1.5:LRA=11"
  const music = o.music
    ? `[${musicInput}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${sec(o.duration)},asetpts=PTS-STARTPTS,` +
      `volume=${o.music.volume},afade=t=in:d=0.8,afade=t=out:st=${sec(Math.max(0, o.duration - 1.5))}:d=1.5`
    : null
  if (o.hasAudio && music)
    parts.push(
      "[ac]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[voice][key]",
      `${music}[bed]`,
      "[bed][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[duck]",
      "[voice][duck]amix=inputs=2:duration=first:normalize=0[mix]",
      `[mix]${loud}[aout]`
    )
  else if (o.hasAudio) parts.push(`[ac]${loud}[aout]`)
  else if (music) parts.push(`${music},${loud}[aout]`)
  const withAudio = o.hasAudio || Boolean(music)

  const encoder =
    o.encoder === "h264_nvenc"
      ? ["-c:v", "h264_nvenc", "-preset", "p6", "-cq", "19", "-b:v", "0"]
      : ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]
  return [
    "-hide_banner",
    "-y",
    ...o.segments.flatMap((s) => [
      "-ss",
      sec(s.start),
      "-t",
      sec(s.end - s.start),
      "-i",
      o.input,
    ]),
    "-f",
    "lavfi",
    "-i",
    `color=c=0xFFE14D:s=1080x12:r=${fps}`,
    ...(o.music ? ["-stream_loop", "-1", "-i", o.music.file] : []),
    "-filter_complex",
    parts.join(";"),
    "-map",
    "[vout]",
    ...(withAudio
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
