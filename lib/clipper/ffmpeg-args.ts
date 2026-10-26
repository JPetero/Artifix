/**
 * Pure ffmpeg argument builders for the clipper (decision 13.42), so they
 * can be snapshot-tested without ffmpeg. Each clip is re-encoded:
 * `-ss`/`-t` input seek, an optional 9:16 center crop scaled to 1080×1920,
 * the ASS captions burned in with `subtitles=` (a file name relative to the
 * job folder, which is ffmpeg's working directory, so Windows drive colons
 * never need filter escaping), and optional fades.
 */

export type Reframe = "vertical" | "original"
export type Encoder = "libx264" | "h264_nvenc"

export type RenderArgsInput = {
  input: string
  output: string
  start: number
  end: number
  reframe: Reframe
  /** ASS file name inside the working directory, or null for none. */
  subtitles: string | null
  fade: boolean
  hasAudio: boolean
  encoder?: Encoder
}

export const FADE_SECONDS = 0.4

const sec = (n: number) => n.toFixed(2)

export function outputSize(
  reframe: Reframe,
  source: { width: number; height: number }
): { width: number; height: number } {
  if (reframe === "vertical") return { width: 1080, height: 1920 }
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2)
  return { width: even(source.width), height: even(source.height) }
}

export function buildRenderArgs(o: RenderArgsInput): string[] {
  const duration = Math.max(0.1, o.end - o.start)
  const video: string[] = []
  if (o.reframe === "vertical")
    video.push(
      "crop=w=min(iw\\,ih*9/16):h=min(ih\\,iw*16/9)",
      "scale=1080:1920:flags=lanczos"
    )
  else video.push("scale=trunc(iw/2)*2:trunc(ih/2)*2")
  video.push("setsar=1")
  if (o.subtitles) video.push(`subtitles=${o.subtitles}`)
  const audio: string[] = []
  if (o.fade) {
    const out = sec(Math.max(0, duration - FADE_SECONDS))
    video.push(
      `fade=t=in:st=0:d=${FADE_SECONDS}`,
      `fade=t=out:st=${out}:d=${FADE_SECONDS}`
    )
    audio.push(
      `afade=t=in:st=0:d=${FADE_SECONDS}`,
      `afade=t=out:st=${out}:d=${FADE_SECONDS}`
    )
  }
  const encoder =
    o.encoder === "h264_nvenc"
      ? ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "21"]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"]
  return [
    "-hide_banner",
    "-y",
    "-ss",
    sec(o.start),
    "-t",
    sec(duration),
    "-i",
    o.input,
    "-vf",
    video.join(","),
    ...(o.hasAudio && audio.length ? ["-af", audio.join(",")] : []),
    ...encoder,
    "-pix_fmt",
    "yuv420p",
    ...(o.hasAudio ? ["-c:a", "aac", "-b:a", "160k"] : ["-an"]),
    "-movflags",
    "+faststart",
    o.output,
  ]
}

export type ProbeInfo = {
  duration: number
  width: number
  height: number
  hasAudio: boolean
  /** Frames per second of the video stream, when ffmpeg reports it. */
  fps?: number
}

/** Reads `ffmpeg -i <file>` stderr. Null when there is no video stream. */
export function parseProbe(stderr: string): ProbeInfo | null {
  const d = stderr.match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/)
  const v = stderr.match(/Stream #[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/)
  if (!d || !v) return null
  let width = Number(v[1])
  let height = Number(v[2])
  // Phone footage stores portrait frames as landscape plus a rotation.
  if (/rotation of -?90(\.0+)? degrees|rotate\s*:\s*-?(90|270)\b/.test(stderr))
    [width, height] = [height, width]
  return {
    duration: Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]),
    width,
    height,
    hasAudio: /Stream #[^\n]*Audio:/.test(stderr),
    ...fpsOf(stderr),
  }
}

function fpsOf(stderr: string): { fps?: number } {
  const m = stderr.match(/Stream #[^\n]*Video:[^\n]*?(\d+(?:\.\d+)?) fps/)
  return m ? { fps: Number(m[1]) } : {}
}
