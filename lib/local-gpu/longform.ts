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
