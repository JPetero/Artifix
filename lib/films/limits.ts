/**
 * Video Studio films' limits (decision 13.76), shared by the pure model and
 * the database schema. Plain constants: no imports.
 */

/** The aspect ratios both the frame and the clip model accept. */
export const FILM_ASPECTS = ["16:9", "9:16", "1:1"] as const
export type FilmAspect = (typeof FILM_ASPECTS)[number]

export const TITLE_MAX = 80
export const CLIP_PROMPT_MAX = 1500
export const MAX_CLIPS = 40
export const MAX_CLIP_PRODUCTS = 3
export const MIN_DURATION = 3
export const MAX_DURATION = 15
export const MAX_FILMS_PER_USER = 100
/** A clip's narration line (read by the voice model). */
export const NARRATION_MAX = 1000
export const MUSIC_PROMPT_MAX = 1000
/** The music model's range (elevenlabs-music: 3–300 s). */
export const MUSIC_MIN_SECONDS = 3
export const MUSIC_MAX_SECONDS = 300
