import type { GenerationPlane } from "@/generation/catalog"
import { makePlane, type StudioAsset } from "@/lib/studios/plane"

import {
  CAST_KINDS,
  DESCRIPTION_MAX,
  IMAGE_LABEL_MAX,
  LOOK_OUTFIT_MAX,
  MAX_IMAGES,
  MAX_LOOK_IMAGES,
  MAX_LOOKS,
  NAME_MAX,
  type CastKind,
} from "./limits"
import { withStyle, type StylePack } from "./styles"

/**
 * The Cast library (decision 13.78): reusable characters, outfits, locations
 * and products a user keeps and casts into generations, so the same person,
 * place or product stays consistent from shot to shot. A character keeps
 * looks: the character in one outfit, with its own images. Pure rules and
 * builders: safe in client components, server code and tests.
 */

export {
  CAST_KINDS,
  DESCRIPTION_MAX,
  IMAGE_LABEL_MAX,
  LOOK_OUTFIT_MAX,
  MAX_IMAGES,
  MAX_LOOK_IMAGES,
  MAX_LOOKS,
  MAX_MEMBERS_PER_USER,
  NAME_MAX,
  type CastKind,
} from "./limits"

export const CAST_KIND_LABELS: Record<CastKind, { one: string; many: string }> =
  {
    character: { one: "Character", many: "Characters" },
    outfit: { one: "Outfit", many: "Outfits" },
    location: { one: "Location", many: "Locations" },
    product: { one: "Product", many: "Products" },
  }

export const MAX_SHOT_PRODUCTS = 3

/** The image model every Cast image runs on: up to ten references. */
export const CAST_IMAGE_MODEL = "nano-banana-2.1"
/** The video model "Make it move" runs on (one start frame). */
export const CAST_VIDEO_MODEL = "kling-3-turbo"
export const CAST_MODELS = [CAST_IMAGE_MODEL, CAST_VIDEO_MODEL] as const
/** The image model's reference cap. */
export const MAX_REFERENCES = 10

/** A character trait: a picked chip, or unset ("" = let the model choose). */
export type Trait = {
  key: string
  label: string
  options: readonly string[]
}

/** Character traits (our own lists), in the order the prompt reads them. */
export const CHARACTER_TRAITS: readonly Trait[] = [
  {
    key: "age",
    label: "Age",
    options: [
      "teen (18–19)",
      "twenties",
      "thirties",
      "forties",
      "fifties",
      "sixties and older",
    ],
  },
  {
    key: "presentation",
    label: "Presents as",
    options: ["woman", "man", "androgynous person"],
  },
  {
    key: "build",
    label: "Build",
    options: ["slim", "athletic", "average", "curvy", "broad", "muscular"],
  },
  {
    // Heritage (decision 13.151): without it a model that leans on the text
    // drew the owner's Southeast Asian character as an older white woman.
    key: "heritage",
    label: "Heritage",
    options: [
      "East Asian",
      "Southeast Asian",
      "Filipino",
      "South Asian",
      "Middle Eastern",
      "Black",
      "Latino",
      "white",
      "Pacific Islander",
      "mixed-race",
    ],
  },
  {
    key: "skin",
    label: "Skin tone",
    options: [
      "very fair",
      "fair",
      "light brown",
      "olive",
      "medium brown",
      "dark brown",
      "deep",
    ],
  },
  {
    key: "hair",
    label: "Hair",
    options: [
      "black",
      "dark brown",
      "light brown",
      "blonde",
      "red",
      "grey",
      "dyed pink",
      "shaved",
    ],
  },
  {
    key: "hairStyle",
    label: "Hair style",
    options: [
      "short",
      "bob",
      "shoulder length",
      "long straight",
      "long wavy",
      "curly",
      "braids",
      "ponytail",
      "bun",
    ],
  },
  {
    key: "eyes",
    label: "Eyes",
    options: ["brown", "hazel", "green", "blue", "grey"],
  },
  {
    key: "style",
    label: "Style",
    options: [
      "casual",
      "streetwear",
      "sporty",
      "elegant",
      "business",
      "bohemian",
      "gothic",
      "vintage",
    ],
  },
]

const TRAIT_BY_KEY = new Map(
  CHARACTER_TRAITS.map((trait) => [trait.key, trait])
)

export type CastImage = { url: string; label: string }

export type CastLook = {
  id: string
  name: string
  /** The outfit in words. */
  outfit: string
  /** An outfit from the user's Cast whose images dress the character. */
  outfitId: string | null
  images: CastImage[]
}

/** The editable fields of a Cast member, as the editor sends them. */
export type CastMemberInput = {
  kind: CastKind
  name: string
  description: string
  traits: Record<string, string>
  images: CastImage[]
  looks: CastLook[]
}

/** A Cast member as pages and builders read it. */
export type CastMember = CastMemberInput & {
  id: string
  updatedAt: number
}

type Check<T> = { ok: true; value: T } | { ok: false; error: string }

export function isCastKind(value: unknown): value is CastKind {
  return (CAST_KINDS as readonly unknown[]).includes(value)
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : ""
}

/** A name: required, one line, at most 60 characters. */
export function validateName(value: unknown): Check<string> {
  const name = text(value)
  if (!name) return { ok: false, error: "Give it a name." }
  if (name.length > NAME_MAX)
    return { ok: false, error: `Keep the name under ${NAME_MAX} characters.` }
  return { ok: true, value: name }
}

function images(value: unknown, max: number, what: string): Check<CastImage[]> {
  if (value === undefined) return { ok: true, value: [] }
  if (!Array.isArray(value)) return { ok: false, error: `${what} are invalid.` }
  if (value.length > max)
    return { ok: false, error: `Keep up to ${max} ${what.toLowerCase()}.` }
  const out: CastImage[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!isRecord(item) || typeof item.url !== "string" || !item.url)
      return { ok: false, error: `${what} are invalid.` }
    if (seen.has(item.url)) continue
    seen.add(item.url)
    const label = text(item.label).slice(0, IMAGE_LABEL_MAX)
    out.push({ url: item.url, label })
  }
  return { ok: true, value: out }
}

/**
 * Checks the editor's whole member. Traits and looks belong to characters
 * only (they are dropped for other kinds); unknown traits or options are
 * refused. Image ownership is the server's check, not this one's.
 */
export function validateCastMember(data: unknown): Check<CastMemberInput> {
  if (!isRecord(data)) return { ok: false, error: "Nothing to save." }
  if (!isCastKind(data.kind)) return { ok: false, error: "Pick a kind." }
  const kind = data.kind
  const name = validateName(data.name)
  if (!name.ok) return name
  const description =
    typeof data.description === "string" ? data.description.trim() : ""
  if (description.length > DESCRIPTION_MAX)
    return {
      ok: false,
      error: `Keep the description under ${DESCRIPTION_MAX} characters.`,
    }
  const own = images(data.images, MAX_IMAGES, "Images")
  if (!own.ok) return own

  const traits: Record<string, string> = {}
  const looks: CastLook[] = []
  if (kind === "character") {
    if (data.traits !== undefined && !isRecord(data.traits))
      return { ok: false, error: "Traits are invalid." }
    for (const [key, raw] of Object.entries(data.traits ?? {})) {
      if (raw === "" || raw === null) continue
      const trait = TRAIT_BY_KEY.get(key)
      if (!trait || typeof raw !== "string" || !trait.options.includes(raw))
        return { ok: false, error: "Pick traits from the lists." }
      traits[key] = raw
    }
    if (data.looks !== undefined && !Array.isArray(data.looks))
      return { ok: false, error: "Looks are invalid." }
    const rawLooks = (data.looks ?? []) as unknown[]
    if (rawLooks.length > MAX_LOOKS)
      return { ok: false, error: `Keep up to ${MAX_LOOKS} looks.` }
    const ids = new Set<string>()
    for (const raw of rawLooks) {
      if (!isRecord(raw) || typeof raw.id !== "string" || !UUID.test(raw.id))
        return { ok: false, error: "Looks are invalid." }
      if (ids.has(raw.id)) return { ok: false, error: "Looks are invalid." }
      ids.add(raw.id)
      const lookName = validateName(raw.name)
      if (!lookName.ok) return { ok: false, error: "Give every look a name." }
      const outfit = typeof raw.outfit === "string" ? raw.outfit.trim() : ""
      if (outfit.length > LOOK_OUTFIT_MAX)
        return {
          ok: false,
          error: `Keep each outfit under ${LOOK_OUTFIT_MAX} characters.`,
        }
      const outfitId =
        typeof raw.outfitId === "string" && UUID.test(raw.outfitId)
          ? raw.outfitId
          : null
      const lookImages = images(raw.images, MAX_LOOK_IMAGES, "Look images")
      if (!lookImages.ok) return lookImages
      looks.push({
        id: raw.id,
        name: lookName.value,
        outfit,
        outfitId,
        images: lookImages.value,
      })
    }
  }
  return {
    ok: true,
    value: {
      kind,
      name: name.value,
      description,
      traits,
      images: own.value,
      looks,
    },
  }
}

/** Every image URL a member input holds (its own and its looks'). */
export function memberImageUrls(member: CastMemberInput): string[] {
  return [
    ...member.images.map((image) => image.url),
    ...member.looks.flatMap((look) => look.images.map((image) => image.url)),
  ]
}

// prompts -------------------------------------------------------------------

/** Text as a sentence: trimmed, ending in one stop. */
function sentence(value: string): string {
  const text = value.trim()
  return !text || /[.!?]$/.test(text) ? text : `${text}.`
}

/**
 * One age in years (decision 13.146): "in their twenties" let one batch of
 * portraits range from twenties to forties; a number holds the age.
 */
const AGE_YEARS: Record<string, number> = {
  "teen (18–19)": 19,
  twenties: 25,
  thirties: 35,
  forties: 45,
  fifties: 55,
  "sixties and older": 65,
}

function ageText(age: string): string {
  const years = AGE_YEARS[age]
  if (!years) return ` in their ${age}`
  // Under 30, a number alone still drifted to about 35 (13.146).
  return years < 30 ? `, ${years} years old, youthful face` : `, ${years} years old`
}

/** The character in words: traits in order, then the description. */
export function describeCharacter(member: CastMemberInput): string {
  const t = member.traits
  const parts: string[] = []
  const young = t.age ? (AGE_YEARS[t.age] ?? 99) < 30 : false
  const head = [
    young ? "young" : "",
    t.build,
    t.heritage,
    t.presentation ?? "person",
  ]
    .filter(Boolean)
    .join(" ")
  parts.push(`${member.name}, a ${head}${t.age ? ageText(t.age) : ""}`)
  if (t.skin) parts.push(`${t.skin} skin`)
  if (t.hair || t.hairStyle)
    parts.push(
      t.hair === "shaved"
        ? "shaved head"
        : `${[t.hairStyle, t.hair].filter(Boolean).join(" ")} hair`
    )
  if (t.eyes) parts.push(`${t.eyes} eyes`)
  if (t.style) parts.push(`${t.style} style`)
  const line = parts.join(", ")
  return member.description ? `${line}. ${member.description}` : line
}

/** A subject in words: a character's description, or the member's own. */
export function describeMember(member: CastMemberInput): string {
  if (member.kind === "character") return describeCharacter(member)
  return member.description
    ? `${member.name}: ${member.description}`
    : member.name
}

const KEEP_IDENTITY =
  "Keep the exact same face, identity, skin tone and hair as the reference images."

/** The prompt of a character's base portrait (a clean identity image). */
export function portraitPrompt(member: CastMemberInput): string {
  return [
    sentence(`Portrait photo of ${describeCharacter(member)}`),
    "Front-facing head-and-shoulders portrait, neutral expression, plain light-grey studio backdrop, soft even light, sharp focus, photorealistic.",
    member.images.length ? KEEP_IDENTITY : "",
  ]
    .filter(Boolean)
    .join(" ")
}

/** The prompt of a reference image for an outfit, location or product. */
export function referencePrompt(member: CastMemberInput): string {
  switch (member.kind) {
    case "outfit":
      return sentence(
        `Product photo of an outfit laid flat on a plain light background, every garment visible: ${describeMember(member)}`
      )
    case "location":
      return `${sentence(`Wide establishing photo of a place, no people: ${describeMember(member)}`)} Natural light, photorealistic.`
    case "product":
      return sentence(
        `Clean product photo on a plain white background, centered, studio light: ${describeMember(member)}`
      )
    default:
      return portraitPrompt(member)
  }
}

/** The prompt of a look: the character wearing one outfit, full body. */
export function lookPrompt(
  member: CastMemberInput,
  look: Pick<CastLook, "outfit">,
  outfit: CastMemberInput | null
): string {
  const wearing = [look.outfit, outfit ? describeMember(outfit) : ""]
    .filter(Boolean)
    .join("; ")
  return [
    sentence(`Full-body photo of ${describeCharacter(member)}`),
    "Standing, facing the camera, plain light-grey studio backdrop.",
    wearing ? sentence(`Wearing: ${wearing}`) : "",
    KEEP_IDENTITY,
    outfit?.images.length
      ? "Dress them in the exact outfit shown in the outfit reference images."
      : "",
  ]
    .filter(Boolean)
    .join(" ")
}

// planes --------------------------------------------------------------------

function asset(image: CastImage, index: number, owner: string): StudioAsset {
  return {
    id: `${owner}:${index}:${image.url}`,
    url: image.url,
    kind: "image",
    ...(image.label ? { name: image.label } : {}),
  }
}

function assets(
  list: readonly CastImage[],
  owner: string,
  max: number
): StudioAsset[] {
  return list.slice(0, max).map((image, index) => asset(image, index, owner))
}

/** The identity images of a character: the look's, else its own (≤ max). */
function identity(
  member: CastMember,
  look: CastLook | null,
  max: number
): StudioAsset[] {
  const own = assets(member.images, member.id, max)
  if (!look?.images.length) return own
  return [...assets(look.images, look.id, max), ...own].slice(0, max)
}

export type ImageSettings = { aspectRatio: string; imageSize: string }

/** A member's base image: a character portrait or a reference photo. */
export function basePlane(
  member: CastMember,
  settings: ImageSettings
): GenerationPlane {
  return makePlane({
    model: CAST_IMAGE_MODEL,
    prompt: referencePrompt(member),
    settings,
    media: { reference: assets(member.images, member.id, 4) },
  })
}

/** Portrait options when a character is made from scratch (13.142). */
export const PORTRAIT_OPTIONS = 4

/**
 * A character sheet (decision 13.142): the kept face in the views and
 * expressions every later shot leans on, each made from the character's
 * images as references, plain background, so they can be added back as
 * identity images.
 */
export const SHEET_VIEWS: readonly { label: string; scene: string }[] = [
  { label: "Front", scene: "Head-and-shoulders portrait, facing the camera, neutral expression, plain light grey studio background, soft even light." },
  { label: "Three-quarter", scene: "Head-and-shoulders portrait, head turned three-quarters to the left, neutral expression, plain light grey studio background, soft even light." },
  { label: "Profile", scene: "Head-and-shoulders portrait in profile, facing right, plain light grey studio background, soft even light." },
  { label: "Smiling", scene: "Head-and-shoulders portrait, facing the camera, smiling warmly, plain light grey studio background, soft even light." },
  { label: "Serious", scene: "Head-and-shoulders portrait, facing the camera, serious thoughtful expression, plain light grey studio background, soft even light." },
  { label: "Full body", scene: "Full-body photo standing, facing the camera, arms relaxed, plain light grey studio background, soft even light." },
]

export function sheetPlanes(
  member: CastMember,
  settings: ImageSettings
): { label: string; plane: GenerationPlane }[] {
  return SHEET_VIEWS.map((view) => ({
    label: `Sheet: ${view.label}`,
    plane: shotPlane(
      { character: member, look: null, location: null, products: [], scene: view.scene },
      settings
    ),
  }))
}

/** A look: the character's images plus the outfit's, as references. */
export function lookPlane(
  member: CastMember,
  look: CastLook,
  outfit: CastMember | null,
  settings: ImageSettings
): GenerationPlane {
  const references = [
    ...identity(member, null, 4),
    ...(outfit ? assets(outfit.images, outfit.id, 3) : []),
  ]
  return makePlane({
    model: CAST_IMAGE_MODEL,
    prompt: lookPrompt(member, look, outfit),
    settings,
    media: { reference: references },
  })
}

export type ShotInput = {
  character: CastMember
  look: CastLook | null
  location: CastMember | null
  products: readonly CastMember[]
  scene: string
  /** A style pack's direction (decision 13.80). */
  style?: StylePack | null
  /** Outfit pictures uploaded for this shot (decision 13.149), up to three. */
  outfitImages?: readonly StudioAsset[]
}

/** Outfit pictures a shot takes (13.149). */
export const MAX_SHOT_OUTFIT_IMAGES = 3

/**
 * A shot: the character (its look's images first), the location and up to
 * three products as references, and a prompt naming who is who. References
 * are capped to the model's ten: identity 4, location 2, products 1 each.
 */
export function shotPlane(
  shot: ShotInput,
  settings: ImageSettings
): GenerationPlane {
  const references = [
    ...identity(shot.character, shot.look, 4),
    // Right after the face, so even a one-reference engine pairs them (13.149).
    ...(shot.outfitImages ?? []).slice(0, MAX_SHOT_OUTFIT_IMAGES),
    ...(shot.location ? assets(shot.location.images, shot.location.id, 2) : []),
    ...shot.products
      .slice(0, MAX_SHOT_PRODUCTS)
      .flatMap((product) => assets(product.images, product.id, 1)),
  ].slice(0, MAX_REFERENCES)
  return makePlane({
    model: CAST_IMAGE_MODEL,
    prompt: withStyle(shotPrompt(shot), shot.style ?? null),
    settings,
    media: { reference: references },
  })
}

export function shotPrompt(shot: ShotInput): string {
  const { character, look, location, products } = shot
  return [
    sentence(shot.scene),
    sentence(`The person is ${describeCharacter(character)}`),
    look?.outfit ? sentence(`Wearing: ${look.outfit}`) : "",
    shot.outfitImages?.length
      ? "Dress the person in the outfit shown in the outfit pictures, exactly as it is."
      : "",
    location ? sentence(`Setting: ${describeMember(location)}`) : "",
    products.length
      ? sentence(
          `Featuring ${products
            .slice(0, MAX_SHOT_PRODUCTS)
            .map(describeMember)
            .join("; ")}`
        )
      : "",
    KEEP_IDENTITY,
    location?.images.length
      ? "Match the place shown in the location references."
      : "",
    products.some((product) => product.images.length)
      ? "Show the products exactly as in their references."
      : "",
    "Photorealistic.",
  ]
    .filter(Boolean)
    .join(" ")
}

/** "Make it move": one image as the start frame of a short clip. */
export function movePlane(
  image: StudioAsset,
  direction: string,
  settings: { duration: number }
): GenerationPlane {
  return makePlane({
    model: CAST_VIDEO_MODEL,
    prompt:
      direction.trim() ||
      "Natural, subtle motion: the person breathes, blinks and shifts slightly; gentle camera push-in.",
    settings,
    media: { start: [image] },
  })
}
