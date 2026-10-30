import type { FilmAspect } from "./limits"

/**
 * One-file film export in the browser (decision 13.82): the finished clips
 * play into a canvas with the narration and music mixed in, and the
 * browser's MediaRecorder saves the result. No server, no ffmpeg, no
 * credits. Pure helpers here; the recorder is components/films/film-export.
 */

/** The export size by aspect (720p class). */
export const EXPORT_SIZES: Record<
  FilmAspect,
  { width: number; height: number }
> = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 960, height: 960 },
}

/** Export sizes (decision 13.128): 720p is the browser's light default. */
export const EXPORT_QUALITIES = ["720p", "1080p", "4k"] as const
export type ExportQuality = (typeof EXPORT_QUALITIES)[number]

const SHORT_SIDE: Record<ExportQuality, number> = {
  "720p": 720,
  "1080p": 1080,
  "4k": 2160,
}

/**
 * The frame size of an export: the short side 720, 1080 or 2160 pixels
 * (a square film gets 4/3 of that, as EXPORT_SIZES does at 720p), even
 * numbers for H.264.
 */
export function exportSize(
  aspect: FilmAspect,
  quality: ExportQuality
): { width: number; height: number } {
  const short = SHORT_SIDE[quality]
  const even = (n: number) => Math.round(n / 2) * 2
  if (aspect === "1:1") {
    const side = even((short * 4) / 3)
    return { width: side, height: side }
  }
  const long = even((short * 16) / 9)
  return aspect === "16:9"
    ? { width: long, height: short }
    : { width: short, height: long }
}

/** The browser recorder's video bitrate for a size (13.128). */
export function exportBitrate(quality: ExportQuality): number {
  return quality === "720p"
    ? 6_000_000
    : quality === "1080p"
      ? 10_000_000
      : 35_000_000
}

/** The browser records up to 1080p; 4K is the engine's (13.128). */
export function browserCanExport(quality: ExportQuality): boolean {
  return quality !== "4k"
}

/** Containers in preference order: MP4 where the browser records it, else WebM. */
export const EXPORT_TYPES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
] as const

export function pickExportType(
  isSupported: (type: string) => boolean
): string | null {
  return EXPORT_TYPES.find((type) => isSupported(type)) ?? null
}

/** The file extension for a recorded type. */
export function exportExtension(type: string): "mp4" | "webm" {
  return type.startsWith("video/mp4") ? "mp4" : "webm"
}

/** Only MP4 can go to the library (the upload contract accepts video/mp4). */
export function canSaveExport(type: string): boolean {
  return exportExtension(type) === "mp4"
}

/** A safe file name from the film's title. */
export function exportFileName(title: string, type: string): string {
  const base =
    title
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .toLowerCase()
      .slice(0, 60) || "film"
  return `${base}.${exportExtension(type)}`
}

/**
 * Where a source frame lands in the canvas: scaled to fit inside it,
 * centered, letterboxed with black (never cropped or stretched).
 */
export function containRect(
  source: { width: number; height: number },
  target: { width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  if (!source.width || !source.height)
    return { x: 0, y: 0, width: target.width, height: target.height }
  const scale = Math.min(
    target.width / source.width,
    target.height / source.height
  )
  const width = Math.round(source.width * scale)
  const height = Math.round(source.height * scale)
  return {
    x: Math.round((target.width - width) / 2),
    y: Math.round((target.height - height) / 2),
    width,
    height,
  }
}

/** The music's gain under the narration (matches the preview player). */
export const MUSIC_GAIN = 0.35

/** Seconds each clip fades in and out at its joins (13.85, after SimpliGen). */
export const CLIP_FADE = 0.25

/**
 * A clip's picture opacity and sound level at `time` seconds: a short fade in
 * at its start and out at its end, so joins dip briefly instead of jumping.
 * Never more than a quarter of a short clip.
 */
export function clipFade(time: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 1
  const fade = Math.min(CLIP_FADE, duration / 4)
  const level = Math.min(time / fade, (duration - time) / fade, 1)
  return Math.max(0, Math.min(1, level))
}
