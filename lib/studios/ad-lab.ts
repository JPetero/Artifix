import { enumDefault, rangeField } from "./fields"
import {
  blocked,
  finish,
  makePlane,
  type StudioAsset,
  type StudioBuild,
} from "./plane"

/**
 * Ad Lab (decision 13.32): two ways to make ad creative. "Concepts" sends a
 * product brief to Ads Studio, which writes and renders 1–8 different ad
 * concepts. "Product shoot" stages product photos (and optionally a person
 * wearing or holding the product) with Marketing Studio Image, from one of
 * our shot styles or one of the platform's own presets.
 */

export const CONCEPTS_MODEL = "ads-studio"
export const SHOOT_MODEL = "marketing-studio-image"

export type ConceptsForm = {
  brief: string
  niche: string
  audience: string
  language: string
  count: number
  aspectRatio: string
  products: StudioAsset[]
}

export function initialConceptsForm(): ConceptsForm {
  return {
    brief: "",
    niche: "",
    audience: "",
    language: "",
    count: 4,
    aspectRatio: enumDefault(CONCEPTS_MODEL, "aspectRatio"),
    products: [],
  }
}

export function buildConcepts(form: ConceptsForm): StudioBuild {
  if (!form.brief.trim())
    return blocked("Describe the product and what the ads should say.")
  const range = rangeField(CONCEPTS_MODEL, "batchSize")
  return finish([
    {
      label: `${form.count} ad concepts`,
      plane: makePlane({
        model: CONCEPTS_MODEL,
        prompt: form.brief,
        settings: {
          batchSize: Math.min(range.max, Math.max(range.min, form.count)),
          aspectRatio: form.aspectRatio,
          niche: form.niche.trim(),
          targetAudience: form.audience.trim(),
          language: form.language.trim(),
        },
        media: { reference: form.products },
      }),
    },
  ])
}

/** Our shot styles: each is a prompt template around the product. */
export type ShootStyle = {
  id: string
  label: string
  description: string
  template: string
}

export const SHOOT_STYLES: readonly ShootStyle[] = [
  {
    id: "packshot",
    label: "Studio packshot",
    description: "Seamless backdrop, crisp light",
    template:
      "A clean studio packshot of {product} on a seamless backdrop, soft key light, crisp reflections, centered and sharp.",
  },
  {
    id: "lifestyle",
    label: "Lifestyle",
    description: "In use, in a real setting",
    template:
      "A natural lifestyle photo of {product} in everyday use, warm daylight, candid and authentic.",
  },
  {
    id: "on-model",
    label: "On model",
    description: "Worn or held by a person",
    template:
      "An editorial fashion photo of a model wearing or holding {product}, confident pose, magazine lighting.",
  },
  {
    id: "flat-lay",
    label: "Flat lay",
    description: "Top-down, styled props",
    template:
      "A top-down flat lay of {product} with a few styled props, even soft light, tidy composition.",
  },
  {
    id: "billboard",
    label: "Hero banner",
    description: "Bold, with room for copy",
    template:
      "A bold advertising hero image of {product}, dramatic light, strong color, with clear empty space for a headline.",
  },
]

export type ShootForm = {
  /** What the product is, in a few words. */
  product: string
  style: string
  /** Extra direction, appended to the prompt. */
  extra: string
  products: StudioAsset[]
  /** A person (model or character) to feature with the product. */
  person: StudioAsset | null
  /** A platform preset (Preset mode), or null for our shot style. */
  presetId: string | null
  version: string
  resolution: string
  aspectRatio: string
}

export function initialShootForm(): ShootForm {
  return {
    product: "",
    style: SHOOT_STYLES[0]!.id,
    extra: "",
    products: [],
    person: null,
    presetId: null,
    version: enumDefault(SHOOT_MODEL, "version"),
    resolution: enumDefault(SHOOT_MODEL, "resolution"),
    aspectRatio: enumDefault(SHOOT_MODEL, "aspectRatio"),
  }
}

/** The prompt the shoot sends: the style around the product, then extras. */
export function shootPrompt(form: ShootForm): string {
  const product = form.product.trim() || "the product in the photos"
  const style =
    SHOOT_STYLES.find((item) => item.id === form.style) ?? SHOOT_STYLES[0]!
  const parts = [
    form.presetId
      ? `Feature ${product}.`
      : style.template.replace("{product}", product),
    form.person
      ? "Feature the person from the last reference photo with the product."
      : "",
    form.extra.trim(),
  ]
  return parts.filter(Boolean).join(" ")
}

export function buildShoot(form: ShootForm): StudioBuild {
  if (!form.products.length) return blocked("Add a photo of your product.")
  const person = form.person ? [form.person] : []
  const preset = form.presetId
  // Preset mode takes the product first and an optional person second.
  const references = preset
    ? [form.products[0]!, ...person]
    : [...form.products, ...person]
  return finish([
    {
      label: preset ? "Preset product shoot" : "Product shoot",
      plane: makePlane({
        model: SHOOT_MODEL,
        inputMode: preset ? "preset" : "references",
        prompt: shootPrompt(form),
        settings: {
          version: form.version,
          resolution: form.resolution,
          aspectRatio: form.aspectRatio,
          ...(preset ? { presetId: preset } : {}),
        },
        media: { reference: references },
      }),
    },
  ])
}
