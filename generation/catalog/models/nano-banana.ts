// Nano Banana (Google), direct provider `google` (decision 13.33), 2 entries, Live:
//   https://ai.google.dev/gemini-api/docs/image-generation (models, reference
//   limits, sizes)
//   https://ai.google.dev/api/interactions-api (request and response)
// Records `google/<model>/interactions` in docs/provider-model-schemas.json
// (retrieved 2026-10-25). One synchronous POST /v1beta/interactions: the
// prompt and any references as `input` content items, the size and aspect
// ratio in `response_format`, `store: false`. References go in as our own
// URLs (`{ type: "image", uri }`) and the adapter inlines them as base64.
// No reference = text to image; references = edit. The prompt is our cap of
// 4,000 characters (the API sets none; the price allowance assumes it).
// Aspect ratios: the reference's ImageResponseFormat enum, less the 1:8,
// 8:1, 1:4 and 4:1 extremes the guide does not list for these models;
// unset lets the model choose (from the references when there are some).
import { defineModel } from "../defaults"
import type { BodyContext, SettingField } from "../types"
import { NONE } from "../types"

const SOURCES = [
  {
    kind: "docs",
    url: "https://ai.google.dev/gemini-api/docs/image-generation",
  },
  { kind: "docs", url: "https://ai.google.dev/api/interactions-api" },
] as const

const SETTINGS: Record<string, SettingField> = {
  aspectRatio: {
    type: "enum",
    values: [
      "1:1",
      "2:3",
      "3:2",
      "3:4",
      "4:3",
      "4:5",
      "5:4",
      "9:16",
      "16:9",
      "21:9",
    ],
    default: NONE,
    noDefault: true,
    noneLabel: "Auto",
    label: "Aspect ratio",
  },
  imageSize: {
    type: "enum",
    values: ["1K", "2K", "4K"],
    default: "1K",
    label: "Size",
  },
}

/** The documented Interactions body for one Gemini image model. */
function interactionBody(model: string) {
  return ({ prompt, settings, urls }: BodyContext): Record<string, unknown> => {
    const aspect = settings.aspectRatio
    return {
      model,
      input: [
        { type: "text", text: prompt },
        ...urls("reference").map((uri) => ({ type: "image", uri })),
      ],
      response_format: {
        type: "image",
        image_size: settings.imageSize,
        ...(typeof aspect === "string" && aspect
          ? { aspect_ratio: aspect }
          : {}),
      },
      store: false,
    }
  }
}

export const nanoBanana21 = defineModel({
  id: "nano-banana-2.1",
  surface: "image",
  label: "Nano Banana 2.1",
  family: "nano-banana",
  provider: "Google",
  platform: "google",
  status: "live",
  description:
    "Google's everyday image model: fast text-to-image and edits that blend up to ten references.",
  bestFor:
    "Quick concepts, product shots and edits that keep a subject consistent across several reference images.",
  badges: ["NEW"],
  category: "GENERAL",
  tabs: ["create", "edit"],
  order: 40,
  aliases: ["Gemini Nano Banana 2.1", "Gemini image"],
  sources: SOURCES,
  settings: SETTINGS,
  workflows: [
    {
      id: "generate-and-edit",
      label: "Generate and edit",
      path: "google/gemini-nano-banana-2.1/interactions",
      // The guide's table: up to 10 object images (and 5 character images,
      // 14 in all); one list here, at the object cap.
      media: {
        reference: {
          field: "input",
          max: 10,
          formats: ["png", "jpg", "jpeg", "webp"],
        },
      },
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["aspectRatio", "imageSize"],
      body: interactionBody("gemini-nano-banana-2.1"),
    },
  ],
})

export const nanoBananaPro = defineModel({
  id: "nano-banana-pro",
  surface: "image",
  label: "Nano Banana Pro",
  family: "nano-banana",
  provider: "Google",
  platform: "google",
  status: "live",
  description:
    "Google's premium image model for detailed, text-accurate images up to 4K and precise edits.",
  bestFor:
    "Finished assets: posters and layouts with legible text, infographics and high-resolution edits from up to six references.",
  badges: ["4K"],
  category: "DESIGN",
  tabs: ["create", "edit"],
  order: 41,
  aliases: ["Gemini 3 Pro Image"],
  sources: SOURCES,
  settings: SETTINGS,
  workflows: [
    {
      id: "generate-and-edit",
      label: "Generate and edit",
      path: "google/gemini-3-pro-image/interactions",
      // The guide's table: up to 6 object images (and 3 style references).
      media: {
        reference: {
          field: "input",
          max: 6,
          formats: ["png", "jpg", "jpeg", "webp"],
        },
      },
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["aspectRatio", "imageSize"],
      body: interactionBody("gemini-3-pro-image"),
    },
  ],
})

const models = [nanoBanana21, nanoBananaPro]
export default models
