// Seedream (ByteDance), direct provider `byteplus` (BytePlus ModelArk,
// decision 13.33), 2 entries, Live:
//   https://docs.byteplus.com/en/docs/ModelArk/1541523 (image generation API)
//   https://docs.byteplus.com/en/docs/modelark/model-list (model ids)
// Records `byteplus/<model>/images/generations` in
// docs/provider-model-schemas.json (retrieved 2026-10-25). One synchronous
// POST /images/generations per run, answered as base64
// (`response_format: "b64_json"`). The Seedream 5.0 pro and flash models:
// - size by resolution level, 1K / 1.5K / 2K (default 2K); the docs' first
//   method, where the prompt describes the aspect ratio or shape;
// - up to 10 reference images (`image`, our URLs inlined as base64 data
//   URLs by the adapter); none = text to image;
// - `watermark` (documented default true, an "AI-generated" mark): ours is
//   off unless the user turns it on;
// - the prompt is our cap of 4,000 characters (the docs recommend at most
//   600 English words). Sequential generation, layer decomposition and
//   transparent backgrounds are not offered.
import { defineModel } from "../defaults"
import type { BodyContext, SettingField } from "../types"

const SOURCES = [
  { kind: "docs", url: "https://docs.byteplus.com/en/docs/ModelArk/1541523" },
  {
    kind: "docs",
    url: "https://docs.byteplus.com/en/docs/modelark/model-list",
  },
] as const

const SETTINGS: Record<string, SettingField> = {
  size: {
    type: "enum",
    values: ["1K", "1.5K", "2K"],
    default: "2K",
    label: "Resolution",
    description:
      "Describe the aspect ratio or shape in the prompt; the model sizes the image to it.",
  },
  watermark: {
    type: "boolean",
    label: "AI watermark",
    default: false,
    description: "Adds an “AI-generated” mark in the lower-right corner.",
  },
}

function seedreamBody(model: string) {
  return ({ prompt, settings, urls }: BodyContext): Record<string, unknown> => {
    const references = urls("reference")
    return {
      model,
      prompt,
      ...(references.length ? { image: references } : {}),
      size: settings.size,
      response_format: "b64_json",
      watermark: settings.watermark,
    }
  }
}

const REFERENCES = {
  reference: {
    field: "image",
    max: 10,
    formats: ["png", "jpg", "jpeg", "webp"],
  },
} as const

export const seedream5Pro = defineModel({
  id: "seedream-5-pro",
  surface: "image",
  label: "Seedream 5.0 Pro",
  family: "seedream",
  provider: "ByteDance",
  platform: "byteplus",
  status: "live",
  description:
    "ByteDance's flagship image model for crisp, detailed images and precise multi-reference edits.",
  bestFor:
    "Polished product and lifestyle shots, posters with text, and edits that combine up to ten references.",
  badges: ["NEW"],
  category: "GENERAL",
  tabs: ["create", "edit"],
  order: 43,
  aliases: ["Seedream", "Seedream 5", "Dola Seedream"],
  sources: SOURCES,
  settings: SETTINGS,
  workflows: [
    {
      id: "edit",
      label: "Edit",
      path: "byteplus/dola-seedream-5-0-pro-260628/images/generations",
      media: REFERENCES,
      requiredRoles: ["reference"],
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["size", "watermark"],
      body: seedreamBody("dola-seedream-5-0-pro-260628"),
    },
    {
      id: "generate",
      label: "Generate",
      path: "byteplus/dola-seedream-5-0-pro-260628/images/generations",
      media: {},
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["size", "watermark"],
      body: seedreamBody("dola-seedream-5-0-pro-260628"),
    },
  ],
})

export const seedream5Flash = defineModel({
  id: "seedream-5-flash",
  surface: "image",
  label: "Seedream 5.0 Flash",
  family: "seedream",
  provider: "ByteDance",
  platform: "byteplus",
  status: "live",
  description:
    "The fast, low-cost Seedream 5.0 for quick drafts and edits from up to ten references.",
  bestFor:
    "Rapid iteration and batches of variations where speed and price matter more than the last detail.",
  badges: ["FAST"],
  category: "FAST",
  tabs: ["create", "edit"],
  order: 44,
  aliases: ["Seedream Flash"],
  sources: SOURCES,
  settings: SETTINGS,
  workflows: [
    {
      id: "generate-and-edit",
      label: "Generate and edit",
      path: "byteplus/dola-seedream-5-0-flash-260915/images/generations",
      media: REFERENCES,
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["size", "watermark"],
      body: seedreamBody("dola-seedream-5-0-flash-260915"),
    },
  ],
})

const models = [seedream5Pro, seedream5Flash]
export default models
