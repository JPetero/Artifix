// Soul (Higgsfield), 4 Image entries (model-catalog §4.2, decisions 4.5, 4.7):
//   Soul 2.0, docs family `soul-2`, Live:
//     https://docs.higgsfield.ai/docs/models/soul-2/generate
//   Soul Cinema, docs family `soul-cinema`, Live:
//     https://docs.higgsfield.ai/docs/models/soul-cinema/generate
//   Soul Standard, docs family `soul-standard`, Live:
//     https://docs.higgsfield.ai/docs/models/soul-standard/generate
//   Soul 2.0 Image to Image, console family `soul-2`, Console-documented
//   (decisions 13.10):
//     https://open.higgsfield.ai/models/higgsfield-ai/soul/v2/image-to-image/playground
// Never sent: `custom_reference_id` / `custom_reference_strength` (Soul ID
// training is v2, decisions 13.9 and 4.10); Soul 2.0 `style_strength` (the
// usage notes say it has no effect); Soul Cinema `style_id` (fixed style). An
// empty seed is omitted: Soul 2.0 and Cinema reject an explicit null.
import { defineModel } from "../defaults"
import { single, snakeParams } from "../mappers"
import { SOUL_ASPECT } from "../tokens"
import type { EnumField, ModelSource, SettingField } from "../types"

const docs = (family: string): ModelSource => ({
  kind: "docs",
  url: `https://docs.higgsfield.ai/docs/models/${family}/generate`,
})

const aspectRatio = (fallback: string): EnumField => ({
  type: "enum",
  values: SOUL_ASPECT,
  default: fallback,
})

const shared = {
  // The documented REST labels, not the site's 1.5K / 2K (decisions 13.12).
  resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  batchSize: {
    type: "enum",
    label: "Batch size",
    values: ["1", "4"],
    default: "1",
    integer: true,
    labels: { "1": "1 image", "4": "4 images" },
  },
  enhancePrompt: { type: "boolean", default: false },
  seed: {
    type: "seed",
    min: 1,
    max: 1_000_000,
    advanced: true,
    description: "Leave empty for a random seed.",
  },
} satisfies Record<string, SettingField>

const meta = {
  surface: "image",
  provider: "Higgsfield",
  // No icon: the Higgsfield mark never appears in the UI (decisions 13.22).
} as const

export const soul2 = defineModel({
  ...meta,
  id: "soul-2",
  label: "Soul 2.0",
  family: "soul-2",
  status: "live",
  description:
    "A photoreal model for styled people shots, lookbooks and social content, with optional curated style presets.",
  bestFor:
    "Magazine-style portraits, UGC and lifestyle shots, and looks driven by a style preset.",
  badges: ["TOP"],
  category: "PORTRAIT",
  tabs: ["create"],
  order: 0,
  aliases: ["Soul 2", "SOUL V2"],
  sources: [docs("soul-2")],
  settings: {
    aspectRatio: aspectRatio("1:1"),
    resolution: shared.resolution,
    batchSize: shared.batchSize,
    enhancePrompt: {
      ...shared.enhancePrompt,
      description:
        "Rewrites the prompt before generating. Short prompts may be enhanced even when this is off.",
    },
    // Fed by GET /v1/text2image/soul-styles/v2 (decisions 3.14); omitted
    // until picked, so the API's default style applies.
    styleId: {
      type: "lookup",
      label: "Style",
      source: "soul-styles-v2",
      format: "uuid",
    },
    seed: shared.seed,
  },
  workflows: [
    {
      id: "text-to-image",
      label: "Text to image",
      path: "higgsfield-ai/soul/v2/standard",
      media: {},
      prompt: { required: true },
      params: snakeParams(
        "aspectRatio",
        "resolution",
        "enhancePrompt",
        "styleId",
        "seed",
        "batchSize"
      ),
    },
  ],
})

export const soulCinema = defineModel({
  ...meta,
  id: "soul-cinema",
  label: "Soul Cinema",
  family: "soul-cinema",
  status: "live",
  description: "Soul tuned for film-still mood and cinematic lighting.",
  bestFor: "Cinematic stills, concept frames and moody storytelling scenes.",
  badges: ["TOP"],
  category: "CINEMATIC",
  tabs: ["create"],
  order: 1,
  sources: [docs("soul-cinema")],
  settings: {
    aspectRatio: aspectRatio("1:1"),
    resolution: shared.resolution,
    batchSize: shared.batchSize,
    enhancePrompt: shared.enhancePrompt,
    seed: shared.seed,
  },
  workflows: [
    {
      id: "text-to-image",
      label: "Text to image",
      path: "higgsfield-ai/soul/cinema",
      media: {},
      prompt: { required: true },
      params: snakeParams(
        "aspectRatio",
        "enhancePrompt",
        "resolution",
        "seed",
        "batchSize"
      ),
    },
  ],
})

export const soulStandard = defineModel({
  ...meta,
  id: "soul-standard",
  label: "Soul Standard",
  family: "soul-standard",
  status: "live",
  description:
    "First-generation Soul with a style library and a dial for how strongly the style applies.",
  bestFor:
    "Style-driven images where you want to set the style's intensity, with optional single-image steering.",
  category: "GENERAL",
  tabs: ["create"],
  order: 2,
  // The docs call it "SOUL"; the live picker "Higgsfield Soul" (decisions 4.7).
  aliases: ["SOUL"],
  sources: [docs("soul-standard")],
  settings: {
    // 4:3, unlike Soul 2.0 and Cinema (model-catalog §4.2).
    aspectRatio: aspectRatio("4:3"),
    resolution: shared.resolution,
    batchSize: shared.batchSize,
    enhancePrompt: shared.enhancePrompt,
    // Fed by GET /v1/text2image/soul-styles (decisions 3.14).
    styleId: {
      type: "lookup",
      label: "Style",
      source: "soul-styles",
      format: "uuid",
    },
    // Takes effect on this endpoint (unlike Soul 2.0).
    styleStrength: {
      type: "range",
      min: 0,
      max: 1,
      step: 0.01,
      default: 1,
    },
    seed: shared.seed,
  },
  workflows: [
    {
      id: "text-to-image",
      label: "Text to image",
      path: "higgsfield-ai/soul/standard",
      // One optional image that steers prompt enhancement only (usage notes).
      media: { reference: single("image_reference_url") },
      prompt: { required: true },
      params: snakeParams(
        "aspectRatio",
        "enhancePrompt",
        "styleId",
        "styleStrength",
        "resolution",
        "seed",
        "batchSize"
      ),
    },
  ],
})

export const soul2ImageToImage = defineModel({
  ...meta,
  id: "soul-2-image-to-image",
  label: "Soul 2.0 Image to Image",
  family: "soul-2",
  status: "console",
  description:
    "Soul 2.0 driven by a photo you supply: the image sets the scene and the prompt describes the shot, in Soul's photoreal look.",
  bestFor:
    "Re-shooting an existing photo or scene in the Soul 2.0 style, with up to four results per run.",
  category: "EDIT",
  tabs: ["edit"],
  order: 3,
  sources: [
    {
      kind: "console",
      url: "https://open.higgsfield.ai/models/higgsfield-ai/soul/v2/image-to-image/playground",
    },
  ],
  settings: {
    aspectRatio: aspectRatio("4:3"),
    resolution: shared.resolution,
    batchSize: shared.batchSize,
    // The console names no style list for this endpoint; it is the Soul 2
    // family, so we offer the Soul 2.0 styles (inferred).
    styleId: {
      type: "lookup",
      label: "Style",
      source: "soul-styles-v2",
      format: "uuid",
    },
    seed: shared.seed,
  },
  workflows: [
    {
      id: "image-to-image",
      label: "Image to image",
      path: "higgsfield-ai/soul/v2/image-to-image",
      media: { reference: single("image_url") },
      requiredRoles: ["reference"],
      prompt: { required: true },
      // `enhance_prompt` is not offered: the console says reference-image
      // prompt processing is always on for this model.
      params: snakeParams(
        "aspectRatio",
        "resolution",
        "styleId",
        "seed",
        "batchSize"
      ),
    },
  ],
})

const models = [soul2, soulCinema, soulStandard, soul2ImageToImage]
export default models
