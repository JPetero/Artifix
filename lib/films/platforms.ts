import { PLATFORMS, SAFE_ZONES, type Platform } from "@/lib/clipper/captions"

/**
 * Made-for-platform films (decision 13.98): a 9:16 film can name the app it
 * is for, and its captions then keep clear of that app's buttons and text,
 * using the same safe zones as the clipper's shorts (13.42). Pure.
 */

export { PLATFORMS as FILM_PLATFORMS, type Platform as FilmPlatform }

export const PLATFORM_LABELS: Record<Platform, string> = {
  tiktok: "TikTok",
  reels: "Instagram Reels",
  shorts: "YouTube Shorts",
}

/** Kept clear at the top (the app's header and search). */
const TOP: Record<Platform | "none", number> = {
  tiktok: 0.1,
  reels: 0.1,
  shorts: 0.08,
  none: 0.06,
}

/** The frame's safe area as fractions: margins at top, bottom and right. */
export type SafeZone = { top: number; bottom: number; right: number }

export function isFilmPlatform(value: unknown): value is Platform {
  return (PLATFORMS as readonly unknown[]).includes(value)
}

export function safeZone(platform: Platform | null): SafeZone {
  const key = platform ?? "none"
  return { top: TOP[key], ...SAFE_ZONES[key] }
}
