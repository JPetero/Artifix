import type { Word } from "@/lib/clipper/transcript"
import { MP4_METADATA } from "@/lib/local-gpu/longform"

/**
 * Local assembly with ffmpeg (decision 13.43). Pure argument builders, so
 * they are snapshot-tested without ffmpeg:
 *
 * 1. normalizeArgs: every shot to the same size, 24 fps, no audio (models
 *    return different sizes; concat and xfade need one format);
 * 2. joinArgs: cuts (concat) or an xfade chain with per-shot offsets;
 * 3. mixArgs: narration lines placed at their scene start (adelay), music
 *    looped and trimmed to the movie, ducked under the narration with
 *    sidechaincompress, optional burned ASS captions, AI-generated metadata.
 */

export const FPS = 24
export const MAX_CROSSFADE = 1
export const NARRATION_LEAD = 0.3
export const MUSIC_VOLUME = 0.35
/** Reading speed for caption timing when a line's real length is unknown. */
export const SECONDS_PER_WORD = 0.4

const r3 = (n: number) => String(Math.round(n * 1000) / 1000)

export function frameSize(
  aspect: string,
  resolution: string | null | undefined
): { width: number; height: number } {
  const p = Number(/^(\d{3,4})p$/.exec(resolution ?? "")?.[1] ?? 720)
  const short = Math.max(360, Math.min(2160, p))
  const long = Math.round((short * 16) / 9 / 2) * 2
  return aspect === "9:16"
    ? { width: short, height: long }
    : { width: long, height: short }
}

export function normalizeArgs(o: {
  input: string
  output: string
  width: number
  height: number
}): string[] {
  return [
    "-hide_banner",
    "-y",
    "-loglevel",
    "error",
    "-i",
    o.input,
    "-vf",
    [
      `scale=${o.width}:${o.height}:force_original_aspect_ratio=decrease`,
      `pad=${o.width}:${o.height}:(ow-iw)/2:(oh-ih)/2:color=black`,
      "setsar=1",
      `fps=${FPS}`,
      "format=yuv420p",
    ].join(","),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    o.output,
  ]
}

/** Crossfade length that fits every shot (at most half the shortest). */
export function effectiveCrossfade(durations: number[], crossfade: number) {
  if (durations.length < 2) return 0
  return Math.max(
    0,
    Math.min(MAX_CROSSFADE, crossfade, Math.min(...durations) / 2)
  )
}

/** Where each scene starts in the joined movie. */
export function sceneStarts(durations: number[], crossfade: number): number[] {
  const fade = effectiveCrossfade(durations, crossfade)
  const starts: number[] = []
  let t = 0
  durations.forEach((d, i) => {
    starts.push(Math.round(t * 1000) / 1000)
    t += d - (i < durations.length - 1 ? fade : 0)
  })
  return starts
}

export function movieSeconds(durations: number[], crossfade: number): number {
  const fade = effectiveCrossfade(durations, crossfade)
  const sum = durations.reduce((a, b) => a + b, 0)
  return (
    Math.round((sum - fade * Math.max(0, durations.length - 1)) * 1000) / 1000
  )
}

export function joinArgs(o: {
  files: string[]
  durations: number[]
  crossfade: number
  output: string
}): string[] {
  if (!o.files.length) throw new Error("Nothing to join.")
  const fade = effectiveCrossfade(o.durations, o.crossfade)
  const inputs = o.files.flatMap((file) => ["-i", file])
  let graph: string
  if (o.files.length === 1) graph = "[0:v]null[v]"
  else if (fade > 0) {
    const parts: string[] = []
    let last = "[0:v]"
    let offset = 0
    for (let i = 1; i < o.files.length; i++) {
      offset += o.durations[i - 1]! - fade
      const out = i === o.files.length - 1 ? "[v]" : `[x${i}]`
      parts.push(
        `${last}[${i}:v]xfade=transition=fade:duration=${r3(fade)}:offset=${r3(offset)}${out}`
      )
      last = out
    }
    graph = parts.join(";")
  } else
    graph = `${o.files.map((_, i) => `[${i}:v]`).join("")}concat=n=${o.files.length}:v=1:a=0[v]`
  return [
    "-hide_banner",
    "-y",
    "-loglevel",
    "error",
    ...inputs,
    "-filter_complex",
    graph,
    "-map",
    "[v]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    o.output,
  ]
}

export type NarrationClip = { file: string; start: number }

export function mixArgs(o: {
  video: string
  output: string
  seconds: number
  narration: NarrationClip[]
  music: string | null
  /** ASS file name relative to ffmpeg's working directory, or null. */
  subtitles: string | null
}): string[] {
  const inputs = ["-i", o.video]
  const parts: string[] = []
  const narr = o.narration.map((clip, i) => {
    inputs.push("-i", clip.file)
    const ms = Math.max(0, Math.round(clip.start * 1000))
    parts.push(
      `[${i + 1}:a]adelay=${ms}|${ms},aformat=channel_layouts=stereo[n${i}]`
    )
    return `[n${i}]`
  })
  const musicIndex = o.narration.length + 1
  if (o.music) inputs.push("-stream_loop", "-1", "-i", o.music)
  const total = r3(o.seconds)
  const fadeOut = r3(Math.max(0, o.seconds - 2))
  let audio: string | null = null
  if (narr.length) {
    parts.push(
      narr.length === 1
        ? `${narr[0]}apad,atrim=0:${total}[narr]`
        : `${narr.join("")}amix=inputs=${narr.length}:normalize=0:duration=longest,apad,atrim=0:${total}[narr]`
    )
    audio = "[narr]"
  }
  if (o.music) {
    parts.push(
      `[${musicIndex}:a]atrim=0:${total},asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo,volume=${MUSIC_VOLUME},afade=t=out:st=${fadeOut}:d=2[mus]`
    )
    if (audio) {
      parts.push(
        "[narr]asplit=2[voice][key]",
        "[mus][key]sidechaincompress=threshold=0.05:ratio=8:attack=20:release=400[ducked]",
        "[ducked][voice]amix=inputs=2:normalize=0:duration=first[aout]"
      )
      audio = "[aout]"
    } else audio = "[mus]"
  }
  const video = o.subtitles ? "[vout]" : "0:v"
  if (o.subtitles) parts.unshift(`[0:v]subtitles=${o.subtitles}[vout]`)
  return [
    "-hide_banner",
    "-y",
    "-loglevel",
    "error",
    ...inputs,
    ...(parts.length ? ["-filter_complex", parts.join(";")] : []),
    "-map",
    video,
    ...(audio ? ["-map", audio, "-c:a", "aac", "-b:a", "192k"] : ["-an"]),
    ...(o.subtitles
      ? [
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "18",
          "-pix_fmt",
          "yuv420p",
        ]
      : ["-c:v", "copy"]),
    "-t",
    total,
    "-movflags",
    "+faststart",
    ...MP4_METADATA,
    o.output,
  ]
}

/**
 * Caption words from the narration text: each line's words spread from its
 * start over about SECONDS_PER_WORD each, inside its scene (the TTS file's
 * real length is not probed).
 */
export function narrationWords(
  lines: { text: string; start: number; duration: number }[]
): Word[] {
  return lines.flatMap((line) => {
    const words = line.text.split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const span = Math.min(
      Math.max(0.5, line.duration - NARRATION_LEAD),
      words.length * SECONDS_PER_WORD
    )
    const per = span / words.length
    const begin = line.start + NARRATION_LEAD
    return words.map((word, i) => ({
      word,
      start: Math.round((begin + i * per) * 100) / 100,
      end: Math.round((begin + (i + 1) * per) * 100) / 100,
    }))
  })
}
