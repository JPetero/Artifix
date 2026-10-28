/**
 * The Cast library's kinds and limits (decision 13.78), shared by the pure
 * model and the database schema. Plain constants: no imports.
 */

export const CAST_KINDS = [
  "character",
  "outfit",
  "location",
  "product",
] as const
export type CastKind = (typeof CAST_KINDS)[number]

export const NAME_MAX = 60
export const DESCRIPTION_MAX = 1000
export const IMAGE_LABEL_MAX = 40
export const LOOK_OUTFIT_MAX = 500
export const MAX_IMAGES = 12
export const MAX_LOOKS = 12
export const MAX_LOOK_IMAGES = 6
export const MAX_MEMBERS_PER_USER = 200
