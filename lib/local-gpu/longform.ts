import { AI_LABEL, AI_LABEL_DETAIL } from "./labels"

/**
 * Long-form planning (decision 13.41): N Wan clips, each image-to-video
 * from the previous clip's last frame, stitched locally with ffmpeg
 * (optionally with crossfades). Pure: the runner spawns ffmpeg with these
 * arguments.
 */

export const MAX_CLIPS = 240
export const MAX_CROSSFADE = 2

export type LongFormInput = {
  clips: number
  /** One prompt per line; the last line repeats for the remaining clips. */
  prompts: string[]
  frames: number
  fps: number
  crossfade: number
  /** True when clip 1 starts from an uploaded image (image to video). */
  startImage: boolean
  /** Wan 2.1 1.3B (480p), Wan 2.2 5B (720p, 13.47) or MiniMax H3 (13.53). */
  family?: LongFormFamily
}

export type LongFormFamily = "wan21" | "wan22" | "h3"

/** Text-to-video and continuation (image-to-video) workflow per family. */
export const LONGFORM_WORKFLOWS = {
  wan21: { t2v: "wan-t2v", i2v: "wan-i2v" },
  wan22: { t2v: "wan22-t2v", i2v: "wan22-i2v" },
  h3: { t2v: "minimax-h3-t2v", i2v: "minimax-h3-i2v" },
} as const

export function isLongFormFamily(value: string): value is LongFormFamily {
  return value in LONGFORM_WORKFLOWS
}

export type ClipPlan = {
  index: number
  prompt: string
  workflow: (typeof LONGFORM_WORKFLOWS)[LongFormFamily]["t2v" | "i2v"]
  /** Where the start frame comes from. */
  start: "none" | "upload" | "previous-clip"
}

export type LongFormPlan = {
  clips: ClipPlan[]
  clipSeconds: number
  crossfade: number
  totalSeconds: number
}

export function planLongForm(input: LongFormInput): LongFormPlan {
  const count = Math.max(1, Math.min(MAX_CLIPS, Math.floor(input.clips)))
  const prompts = input.prompts.map((p) => p.trim()).filter(Boolean)
  if (!prompts.length) throw new Error("Long-form needs at least one prompt.")
  const clipSeconds = input.frames / input.fps
  const crossfade = Math.max(
    0,
    Math.min(MAX_CROSSFADE, input.crossfade, clipSeconds / 2)
  )
  const clips: ClipPlan[] = Array.from({ length: count }, (_, index) => {
    const start =
      index > 0 ? "previous-clip" : input.startImage ? "upload" : "none"
    return {
      index,
      prompt: prompts[Math.min(index, prompts.length - 1)]!,
      workflow:
        LONGFORM_WORKFLOWS[input.family ?? "wan21"][
          start === "none" ? "t2v" : "i2v"
        ],
      start,
    }
  })
  const totalSeconds = count * clipSeconds - (count - 1) * crossfade
  return {
    clips,
    clipSeconds,
    crossfade,
    totalSeconds: Math.round(totalSeconds * 100) / 100,
  }
}

/** The drawtext filter for the visible corner label (font optional). */
export function labelFilter(fontFile?: string): string {
  const font = fontFile
    ? `fontfile='${fontFile.replace(/\\/g, "/").replace(/:/g, "\\:")}':`
    : ""
  return `drawtext=${font}text='${AI_LABEL}':x=w-tw-16:y=h-th-16:fontsize=h/28:fontcolor=white@0.9:box=1:boxcolor=black@0.45:boxborderw=8`
}

export const MP4_METADATA = [
  "-metadata",
  `comment=${AI_LABEL_DETAIL}`,
  "-metadata",
  `description=${AI_LABEL}`,
]

const ENCODE = [
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-crf",
  "19",
  "-preset",
  "medium",
  "-movflags",
  "+faststart",
]

/** ffmpeg arguments that stitch `files` (clips of `clipSeconds`) into `out`. */
export function stitchArgs(options: {
  files: string[]
  out: string
  clipSeconds: number
  crossfade: number
  label: boolean
  fontFile?: string
}): string[] {
  const { files, clipSeconds, crossfade } = options
  if (!files.length) throw new Error("Nothing to stitch.")
  const inputs = files.flatMap((file) => ["-i", file])
  const parts: string[] = []
  let last = "[0:v]"
  if (files.length === 1) {
    parts.push(`[0:v]null[joined]`)
  } else if (crossfade > 0) {
    for (let i = 1; i < files.length; i++) {
      const offset = (clipSeconds - crossfade) * i
      const outLabel = i === files.length - 1 ? "[joined]" : `[x${i}]`
      parts.push(
        `${last}[${i}:v]xfade=transition=fade:duration=${round(crossfade)}:offset=${round(offset)}${outLabel}`
      )
      last = outLabel
    }
  } else {
    parts.push(
      `${files.map((_, i) => `[${i}:v]`).join("")}concat=n=${files.length}:v=1:a=0[joined]`
    )
  }
  parts.push(
    options.label
      ? `[joined]${labelFilter(options.fontFile)}[v]`
      : `[joined]null[v]`
  )
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...inputs,
    "-filter_complex",
    parts.join(";"),
    "-map",
    "[v]",
    ...ENCODE,
    ...MP4_METADATA,
    options.out,
  ]
}

/** Labels one video: the metadata comment and, when asked, the corner label. */
export function labelVideoArgs(options: {
  input: string
  out: string
  label: boolean
  fontFile?: string
}): string[] {
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    options.input,
    ...(options.label ? ["-vf", labelFilter(options.fontFile)] : []),
    ...(options.label ? ENCODE : ["-c", "copy"]),
    ...MP4_METADATA,
    options.out,
  ]
}

/** The last frame of a clip as a PNG (the next clip's start image). */
export function lastFrameArgs(input: string, out: string): string[] {
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-sseof",
    "-1",
    "-i",
    input,
    // Overwrites the same file per frame: what remains is the last one.
    "-update",
    "1",
    out,
  ]
}

/** Draws the corner label on a PNG (metadata is added separately). */
export function labelImageArgs(
  input: string,
  out: string,
  fontFile?: string
): string[] {
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    input,
    "-vf",
    labelFilter(fontFile),
    out,
  ]
}

function round(n: number): string {
  return String(Math.round(n * 1000) / 1000)
}

/**
 * Stitches clips with a transition per boundary (decision 13.63): 0 is a
 * seamless cut for a clip that continues from the previous clip's last
 * frame (its first frame repeats that frame, so it is dropped), more is a
 * crossfade of that many seconds. Inputs are normalized to one frame rate
 * and time base so concat and xfade can mix. `intermediate` encodes near-
 * lossless for a chunk that is stitched again.
 */
export function stitchSequenceArgs(options: {
  files: string[]
  durations: number[]
  transitions: number[]
  fps: number
  out: string
  label: boolean
  fontFile?: string
  intermediate?: boolean
  /** Inputs whose first frame duplicates the previous clip's last frame. */
  dropFirstFrame?: boolean[]
}): string[] {
  const { files, durations, transitions, fps } = options
  if (!files.length) throw new Error("Nothing to stitch.")
  if (durations.length !== files.length)
    throw new Error("One duration per file.")
  if (transitions.length !== files.length - 1)
    throw new Error("One transition per boundary.")
  const parts: string[] = []
  const lengths = durations.map((d, i) =>
    options.dropFirstFrame?.[i] ? d - 1 / fps : d
  )
  for (const [i] of files.entries()) {
    const trim = options.dropFirstFrame?.[i] ? "trim=start_frame=1," : ""
    parts.push(
      `[${i}:v]${trim}fps=${fps},settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[n${i}]`
    )
  }
  let last = "[n0]"
  let length = lengths[0]!
  for (let i = 1; i < files.length; i++) {
    const t = Math.min(transitions[i - 1]!, length / 2, lengths[i]! / 2)
    const out = `[j${i}]`
    if (t > 0) {
      parts.push(
        `${last}[n${i}]xfade=transition=fade:duration=${round(t)}:offset=${round(length - t)}${out}`
      )
      length += lengths[i]! - t
    } else {
      parts.push(`${last}[n${i}]concat=n=2:v=1:a=0${out}`)
      length += lengths[i]!
    }
    last = out
  }
  parts.push(
    options.label
      ? `${last}${labelFilter(options.fontFile)}[v]`
      : `${last}null[v]`
  )
  const encode = options.intermediate
    ? [
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "12",
        "-preset",
        "medium",
      ]
    : ENCODE
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...files.flatMap((file) => ["-i", file]),
    "-filter_complex",
    parts.join(";"),
    "-map",
    "[v]",
    ...encode,
    ...MP4_METADATA,
    options.out,
  ]
}

export type StitchChunk = { start: number; end: number }

/**
 * Splits a long clip list into chunks of at most `size` (so ffmpeg never
 * opens hundreds of decoders at once); each chunk is stitched near-lossless,
 * then the chunks are joined with the transitions at their boundaries.
 */
export function planStitchChunks(count: number, size = 24): StitchChunk[] {
  const chunks: StitchChunk[] = []
  for (let start = 0; start < count; start += size)
    chunks.push({ start, end: Math.min(count, start + size) })
  return chunks
}
