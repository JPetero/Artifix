/**
 * Showcase media slots (decision 13.34): the site art that `pnpm
 * media:showcase` fills with media made by the app itself. A slot without a
 * `site_media` document keeps our SVG art, so every page renders before any
 * media exists. Shared by the server read, the client provider and the
 * script, so the keys are written in one place.
 */

export type SiteMediaKind = "image" | "video"

/** What a page needs to render one slot. */
export type SiteMediaEntry = {
  url: string
  kind: SiteMediaKind
  /** Alt text; empty for a decorative slot. */
  alt: string
}

/** Slot key → entry. Missing keys fall back to the SVG art. */
export type SiteMediaMap = Readonly<Record<string, SiteMediaEntry>>

/** `backdrop`: the full-bleed hero video behind the headline; the rest are its cards. */
export const HERO_FRAMES = ["backdrop", "left", "centre", "right"] as const
export type HeroFrame = (typeof HERO_FRAMES)[number]

export const AUTH_SLIDES = ["video", "image", "library"] as const
export type AuthSlide = (typeof AUTH_SLIDES)[number]

/** The empty states' three-image composition (ScreenEmptyState). */
export const EMPTY_STATE_SLOTS = [1, 2, 3] as const

export const siteMediaKey = {
  hero: (frame: HeroFrame) => `explore.hero.${frame}`,
  signUp: () => "explore.signup",
  /** A model card preview, per catalog family (ModelEntry.family). */
  model: (family: string) => `model.${family}`,
  /** An effect's cover, used while the preset still has placeholder art. */
  effect: (slug: string) => `effect.${slug}`,
  studio: (slug: string) => `studio.${slug}`,
  auth: (slide: AuthSlide) => `auth.${slide}`,
  empty: (slot: (typeof EMPTY_STATE_SLOTS)[number]) => `empty.${slot}`,
} as const
