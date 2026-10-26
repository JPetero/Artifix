import type { Encoder } from "./ffmpeg-args"
import type { Word } from "./transcript"
import { toSentences } from "./transcript"

/**
 * The short-form editor (decision 13.56): turns a planned clip into an
 * edited short for clipping campaigns, at $0 on the owner's PC. The editing
 * recipe lives here instead of in an AI agent:
 * - hook first: the most gripping line of the clip plays first (a cold open),
 * - jump cuts: pauses longer than `maxGap` are removed, as hard cuts
 *   (dissolves leave a double image, decision 13.62),
 * - punch-ins: every other cut zooms in a little, so the picture keeps moving,
 * - layout: a centre square over a blurred copy ("focus", the default: the
 *   picture is 1080 px tall instead of 608), the whole frame over the blur
 *   ("blur", nobody gets cut off) or a centre 9:16 crop ("crop"),
 * - a headline for the first seconds, word captions retimed to the edit, a
 *   progress bar, and loudness at -14 LUFS (what TikTok, Reels and Shorts
 *   expect).
 * Pure functions, so plans and ffmpeg arguments are testable without ffmpeg.
 */

export type ShortLayout = "focus" | "blur" | "crop"

/** Seconds the headline stays on screen before it fades out. */
export const TITLE_SECONDS = 3

/** The planned clip that stands for the whole-video "best moments" short. */
export const BEST_CLIP_ID = "best"

/**
 * Editing tones (13.57): transitions, effects, colour grade, zoom strength
 * and the music mood that fit together. FFmpeg filters only. Since 13.62
 * only the cinematic tone has a transition, a dip to black: crossfades
 * showed two frames at once, and white flashes on every cut looked cheap.
 */
export const TONES = {
  hype: {
    transition: null,
    flash: false,
    grade: "eq=saturation=1.15:contrast=1.05",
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
    transition: null,
    flash: false,
    grade: "eq=saturation=0.75:contrast=1.04,vignette=PI/4",
    punch: 1.04,
    music: "emotional",
  },
  cinematic: {
    transition: { kind: "fadeblack", seconds: 0.3 },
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
  /**
   * A cold-open hook must start at least this many seconds after the first
   * word: an earlier line plays within seconds anyway, and replaying it
   * wastes a 15 s short (13.62).
   */
  hookAfter: number
  /** The shortest edit (s): sparse talk keeps the action between lines. */
  minSeconds?: number
}

export const SHORT_DEFAULTS: ShortOptions = {
  maxGap: 0.45,
  pad: 0.12,
  hook: true,
  hookAfter: 6,
}

const HOOK_WORDS =
  /\b(wait|what|why|how|never|insane|crazy|unbelievable|best|worst|secret|truth|look|watch|oh|damn|shit|no way|seriously|really)\b/i

const FILLERS = new Set([
  "um",
  "umm",
  "uh",
  "uhh",
  "uhm",
  "erm",
  "er",
  "ah",
  "hmm",
  "mm",
  "mhm",
])

/** "Um,", "Uh…": filler sounds an editor removes (not "like", which carries meaning). */
export function isFiller(word: string): boolean {
  return FILLERS.has(word.toLowerCase().replace(/[^a-z]/g, ""))
}

const STOP = new Set(
  "the a an and or but so to of in on at for with is are was were be been it this that these those i you he she we they me my your his her our their its im youre dont cant just very really then than there here what when who how why where do does did have has had will would can could should not no yes oh ok okay".split(
    " "
  )
)

/** Words worth emphasis: numbers, exclamations, ALL CAPS, long content words. */
export function isKeyword(word: string): boolean {
  const bare = word.replace(/[^A-Za-z0-9$%]/g, "")
  if (!bare) return false
  if (/\d/.test(bare) || /!$/.test(word.trim())) return true
  if (bare.length >= 3 && bare === bare.toUpperCase() && /[A-Z]/.test(bare))
    return true
  return bare.length >= 6 && !STOP.has(bare.toLowerCase())
}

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

  // Spoken runs: split wherever the pause is longer than maxGap, and cut
  // filler words ("um", "uh") out entirely, as an editor would.
  const runs: { start: number; end: number }[] = []
  let run: { start: number; end: number } | null = null
  for (const word of inside) {
    if (isFiller(word.word)) {
      if (run) runs.push(run)
      run = null
      continue
    }
    if (run && word.start - run.end > options.maxGap) {
      runs.push(run)
      run = null
    }
    if (run) run.end = word.end
    else run = { start: word.start, end: word.end }
  }
  if (run) runs.push(run)
  if (!runs.length)
    return {
      segments: [{ start: clip.start, end: clip.end, role: "body" }],
      duration: r2(clip.end - clip.start),
      hook: null,
    }
  const body: Segment[] = runs.map((r) => ({
    start: r2(Math.max(clip.start, r.start - options.pad)),
    end: r2(Math.min(clip.end, r.end + options.pad)),
    role: "body",
  }))

  let hook: Segment | null = null
  let hookText: string | null = null
  if (options.hook) {
    const sentences = toSentences(inside)
    // A cold open must beat the clip's own opening line (13.62).
    const opening = sentences[0]
    let best = opening
      ? hookScore(opening.text, opening.end - opening.start)
      : -Infinity
    for (const [index, s] of sentences.entries()) {
      // The opening line already opens the clip; a hook must come later.
      if (index === 0 || s.start - inside[0]!.start < options.hookAfter)
        continue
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
  // Sparse talk (gameplay between lines) would leave a too-short edit:
  // keep the action between the closest lines, then widen the ends.
  const min = Math.min(options.minSeconds ?? 0, clip.end - clip.start)
  const length = () =>
    [...(hook ? [hook] : []), ...body].reduce(
      (sum, s) => sum + (s.end - s.start),
      0
    )
  while (body.length > 1 && length() < min) {
    let at = 0
    for (let i = 1; i < body.length - 1; i++)
      if (
        body[i + 1]!.start - body[i]!.end <
        body[at + 1]!.start - body[at]!.end
      )
        at = i
    body.splice(at, 2, {
      start: body[at]!.start,
      end: body[at + 1]!.end,
      role: "body",
    })
  }
  if (length() < min) {
    const last = body[body.length - 1]!
    last.end = r2(Math.min(clip.end, last.end + (min - length())))
    body[0]!.start = r2(Math.max(clip.start, body[0]!.start - (min - length())))
  }

  const segments = hook ? [hook, ...body] : body
  return {
    segments,
    duration: r2(segments.reduce((sum, s) => sum + (s.end - s.start), 0)),
    hook: hookText,
  }
}

/** The best-of length: the job's longest clip, 15 to 60 s (13.62). */
export function bestOfSeconds(maxSeconds: number): number {
  return Math.min(60, Math.max(15, Math.round(maxSeconds || 60)))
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
  /** Seconds a transition takes off each cut (0 for hard cuts). */
  perCut = 0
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

  // Short targets (30 s or less): about one moment per 4 s, each at least
  // 2 s, so a 20 s short is 5 beats, not 11 flashes (13.62).
  const brief = target <= 30
  const most = brief ? Math.max(3, Math.round(target / 4)) : Infinity
  const shortest = brief ? 2 : 0
  const chosen: Moment[] = []
  let total = 0
  for (const m of moments.sort((a, b) => b.score - a.score)) {
    if (total >= target || chosen.length >= most) break
    if (m.end - m.start < shortest) continue
    if (chosen.some((c) => m.start < c.end + 0.3 && m.end > c.start - 0.3))
      continue
    // Short targets (15-20 s) skip a moment that would overshoot by more
    // than 15 %, and try the next one.
    if (chosen.length && total + m.end - m.start - perCut > target * 1.15)
      continue
    chosen.push(m)
    total += m.end - m.start - perCut
  }
  // Not enough strong moments for `target` s: fill with the next loudest
  // 3 s stretches (action without talking), still in story order.
  if (total < target * 0.9) {
    const byLoudness = [...energy.entries()].sort((a, b) => b[1] - a[1])
    for (const [t, e] of byLoudness) {
      if (total >= target * 0.95 || e <= 0 || chosen.length >= most) break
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
  /**
   * Pre-cut 1080p files, one per segment (`segmentProxyArgs`). Above 1080p
   * every segment decoding the source at once ran a 16 GB PC out of memory
   * (4K frames are ~12 MB each).
   */
  segmentInputs?: string[]
  /** Source frame size: every segment is scaled to one exact size. */
  source: { width: number; height: number }
  /** Transitions, effects and grade (13.57); none keeps plain cuts. */
  tone?: Tone
  /** Per segment: seconds from its start where a word gets a zoom punch. */
  emphasis?: number[][]
  /** The whoosh track for this short (sfxTrackWav), or none. */
  sfxFile?: string
  /** Background music file and its level (0..1), or none. */
  music?: { file: string; volume: number } | null
  encoder?: Encoder
}

/** True when the source is bigger than 1080p and segments need pre-cuts. */
export function needsProxies(source: {
  width: number
  height: number
}): boolean {
  return source.width * source.height > 1920 * 1080
}

/**
 * One segment cut and scaled to the work frame, near-lossless (CRF 12):
 * run one at a time before the edit, so only one big decoder is in memory.
 */
export function segmentProxyArgs(o: {
  input: string
  output: string
  segment: Segment
  source: { width: number; height: number }
  hasAudio: boolean
}): string[] {
  const frame = workFrame(o.source)
  return [
    "-hide_banner",
    "-y",
    "-ss",
    sec(o.segment.start),
    "-t",
    sec(o.segment.end - o.segment.start),
    "-i",
    o.input,
    "-vf",
    `scale=${frame.w}:${frame.h}:flags=lanczos`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "12",
    "-pix_fmt",
    "yuv420p",
    ...(o.hasAudio ? ["-c:a", "aac", "-b:a", "256k", "-ar", "48000"] : ["-an"]),
    o.output,
  ]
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

/**
 * The whoosh track (13.61): band-passed noise shaped into a 0.45 s whoosh
 * that swells into the cut, placed 0.2 s before each scene change, as one
 * 48 kHz stereo 16-bit WAV the length of the short. Synthesized here rather
 * than by FFmpeg: inside the edit graph it deadlocked, and as a separate
 * filter graph it ran at 0.15x speed. The noise is seeded, so the same cuts
 * always give the same track. Since 13.62 it sits about 12 dB lower, under
 * the voice, and only on scene changes (`sceneCuts`).
 */
export function sfxTrackWav(cuts: number[], duration: number): Buffer {
  const rate = 48000
  const frames = Math.max(1, Math.round(duration * rate))
  const mix = new Float32Array(frames)
  const length = Math.round(0.45 * rate)
  const fadeIn = 0.25 * rate
  // One-pole filters: high-pass at 400 Hz, low-pass at 3.5 kHz (soft, airy).
  const hp = Math.exp((-2 * Math.PI * 400) / rate)
  const lp = 1 - Math.exp((-2 * Math.PI * 3500) / rate)
  let seed = 0x9e3779b9
  const noise = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 0x80000000 - 1
  }
  const whoosh = new Float32Array(length)
  let low = 0
  let prevIn = 0
  let prevHigh = 0
  for (let i = 0; i < length; i++) {
    const x = noise()
    const high = hp * (prevHigh + x - prevIn)
    prevIn = x
    prevHigh = high
    low += lp * (high - low)
    // Eased swell into the cut, quicker tail after it.
    const envelope =
      i < fadeIn
        ? (i / fadeIn) ** 2
        : (1 - (i - fadeIn) / (length - fadeIn)) ** 1.5
    whoosh[i] = low * envelope * 0.16
  }
  for (const t of cuts) {
    const at = Math.max(0, Math.round((t - 0.2) * rate))
    for (let i = 0; i < length && at + i < frames; i++)
      mix[at + i] = mix[at + i]! + whoosh[i]!
  }
  const data = frames * 4
  const wav = Buffer.alloc(44 + data)
  wav.write("RIFF", 0, "ascii")
  wav.writeUInt32LE(36 + data, 4)
  wav.write("WAVEfmt ", 8, "ascii")
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(2, 22) // stereo
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 4, 28)
  wav.writeUInt16LE(4, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36, "ascii")
  wav.writeUInt32LE(data, 40)
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, mix[i]!)) * 32767)
    wav.writeInt16LE(v, 44 + i * 4)
    wav.writeInt16LE(v, 46 + i * 4)
  }
  return wav
}

/** Where each cut lands on the finished timeline (transitions overlap). */
export function cutTimes(segments: Segment[], overlap: number): number[] {
  const out: number[] = []
  let t = 0
  for (const [i, s] of segments.entries()) {
    if (i > 0) out.push(r2(t))
    t += s.end - s.start - overlap
  }
  return out
}

/**
 * The cuts that change scene (13.62): the edit jumps more than `jump`
 * seconds in the source (or goes back, like a cold-open hook). Jump cuts
 * that only drop a pause or a filler stay silent, as an editor keeps them.
 * At most one every `spacing` seconds, none in the first second.
 */
export function sceneCuts(
  segments: Segment[],
  overlap: number,
  jump = 3,
  spacing = 4
): number[] {
  const times = cutTimes(segments, overlap)
  const out: number[] = []
  for (const [i, t] of times.entries()) {
    const gap = segments[i + 1]!.start - segments[i]!.end
    if (Math.abs(gap) <= jump || t < 1) continue
    if (out.length && t - out[out.length - 1]! < spacing) continue
    out.push(t)
  }
  return out
}

/** A zoompan pushing in (+10 %) around each emphasis time, or "" for none. */
export function zoomPunches(
  times: number[],
  frame: { w: number; h: number },
  fps: number
): string {
  const peaks = times.slice(0, 4)
  if (!peaks.length) return ""
  // Inside the single quotes commas are literal (no escaping).
  const bumps = peaks.map((t) => `max(0,1-abs(it-${t.toFixed(2)})/0.2)`)
  const z = bumps.reduce((acc, b) => `max(${acc},${b})`)
  return (
    `,zoompan=z='1+0.1*${z}':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
    `:s=${frame.w}x${frame.h}:fps=${fps}`
  )
}

/** Emphasis times per segment: key words, at most one every 1.5 s. */
export function emphasisTimes(words: Word[], segments: Segment[]): number[][] {
  return segments.map((s) => {
    const out: number[] = []
    for (const w of words) {
      if (w.start < s.start || w.end > s.end || !isKeyword(w.word)) continue
      const t = w.start - s.start
      if (!out.length || t - out[out.length - 1]! >= 1.5) out.push(r2(t))
    }
    return out
  })
}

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
        // Zoom punches: a quick push-in (up to +10 %) peaking on each
        // emphasised word, easing back over 0.2 s either side.
        zoomPunches(o.emphasis?.[i] ?? [], frame, fps) +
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
  // Height of the picture over the blur: the square (focus) or the whole
  // frame scaled to 1080 wide (blur); the full 1920 for the crop layout.
  const picture =
    o.layout === "focus"
      ? 1080
      : o.layout === "blur"
        ? Math.round((1080 * frame.h) / frame.w / 2) * 2
        : 1920
  if (o.layout === "crop")
    parts.push(
      `[${graded}]crop=w=min(iw\\,ih*9/16):h=min(ih\\,iw*16/9),scale=1080:1920:flags=lanczos,setsar=1[lay]`
    )
  else
    parts.push(
      `[${graded}]split[bgs][fgs]`,
      "[bgs]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2,eq=brightness=-0.1[bg]",
      o.layout === "focus"
        ? "[fgs]crop=w=min(iw\\,ih):h=min(iw\\,ih),scale=1080:1080:flags=lanczos,unsharp=5:5:0.35[fg]"
        : "[fgs]scale=1080:-2:flags=lanczos[fg]",
      "[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[lay]"
    )
  let last = "lay"
  if (o.title) {
    // The headline (13.62): centred in the band above the picture, in for
    // the first TITLE_SECONDS, fading in over 0.15 s and out over 0.3 s.
    const y =
      picture < 1920 ? `${(1920 - picture) / 4}-text_h/2` : "h*0.12"
    const out = TITLE_SECONDS - 0.3
    parts.push(
      `[${last}]drawtext=fontfile=${o.title.fontFile}:textfile=${o.title.textFile}:text_align=C:` +
        "fontcolor=white:fontsize=72:line_spacing=12:box=1:boxcolor=black@0.6:boxborderw=26:" +
        `x=(w-text_w)/2:y=${y}:enable='lt(t,${TITLE_SECONDS})':` +
        `alpha='if(lt(t,0.15),t/0.15,if(lt(t,${out}),1,(${TITLE_SECONDS}-t)/0.3))'[ttl]`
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
  // Whooshes (13.61): a pre-rendered track (sfxTrackWav), mixed in like
  // the music. Generating them inside this graph deadlocked ffmpeg.
  const sfxInput = musicInput + (o.music ? 1 : 0)
  const end = o.sfxFile ? "[pre]" : "[aout]"
  const finish = (label: string) =>
    o.sfxFile ? `[${label}]anull${end}` : `[${label}]${loud}${end}`
  if (o.hasAudio && music)
    parts.push(
      "[ac]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[voice][key]",
      `${music}[bed]`,
      "[bed][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[duck]",
      "[voice][duck]amix=inputs=2:duration=first:normalize=0[mix]",
      finish("mix")
    )
  else if (o.hasAudio)
    parts.push(
      "[ac]aformat=sample_rates=48000:channel_layouts=stereo[mix]",
      finish("mix")
    )
  else if (music) parts.push(`${music}[mix]`, finish("mix"))
  const withAudio = o.hasAudio || Boolean(music)
  if (o.sfxFile && withAudio)
    parts.push(
      `[${sfxInput}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:${sec(o.duration)}[sfx]`,
      `[pre][sfx]amix=inputs=2:duration=first:normalize=0,${loud}[aout]`
    )

  const encoder =
    o.encoder === "h264_nvenc"
      ? ["-c:v", "h264_nvenc", "-preset", "p6", "-cq", "19", "-b:v", "0"]
      : ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]
  return [
    "-hide_banner",
    "-y",
    ...o.segments.flatMap((s, i) =>
      o.segmentInputs
        ? ["-i", o.segmentInputs[i]!]
        : ["-ss", sec(s.start), "-t", sec(s.end - s.start), "-i", o.input]
    ),
    "-f",
    "lavfi",
    "-i",
    `color=c=0xFFE14D:s=1080x12:r=${fps}`,
    ...(o.music ? ["-stream_loop", "-1", "-i", o.music.file] : []),
    ...(o.sfxFile ? ["-i", o.sfxFile] : []),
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
