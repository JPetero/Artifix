// GPT Image 2 (OpenAI), direct provider `openai` (decision 13.33), 2 workflows, Live:
//   https://developers.openai.com/api/reference/resources/images/methods/generate
//   https://developers.openai.com/api/reference/resources/images/methods/edit
// Records `openai/gpt-image-2/images/*` in docs/provider-model-schemas.json
// (retrieved 2026-10-25). gpt-image-2 has a published per-image price (the
// guide's table). GPT Image 2.5 lists token rates only, so it is sold with a
// token reserve settled on the reported usage (decision 13.36). Synchronous
// JSON calls that answer base64 images.
// - Quality low / medium / high and the three standard sizes: exactly the
//   configurations the price table covers (`auto` cannot be priced up front).
// - Edits take our cap of 4 references (the docs allow 16); the price
//   allowance for input images assumes it. Prompts are our 4,000-character
//   cap (the docs allow 32,000).
// - `moderation`: "auto" (default) or "low" ("less restrictive filtering").
//   Like Marketing Studio Image's, "low" is mature-only (lib/mature/gate.ts):
//   OpenAI still blocks disallowed content either way.
import { defineModel } from "../defaults"
import type { BodyContext } from "../types"

function imagesBody({ prompt, settings, urls }: BodyContext) {
  const references = urls("reference")
  return {
    ...(references.length
      ? { images: references.map((url) => ({ image_url: url })) }
      : {}),
    prompt,
    model: "gpt-image-2",
    quality: settings.quality,
    size: settings.size,
    moderation: settings.moderation,
  }
}

// GPT Image 2.5 (decision 13.36): `gpt-image-2.5-flare` ("fast, high-quality
// everyday generation") and `gpt-image-2.5-sunburst` ("for workflows where
// editing precision matters most"), one entry with a Variant setting; both
// share the token rates and the output-token calculator. Quality adds
// `xhigh` and `max` (SDK ImageGenerateParams / ImageEditParams).
//   https://developers.openai.com/api/docs/models/gpt-image-2.5-flare
//   https://developers.openai.com/api/docs/guides/image-generation
function images25Body({ prompt, settings, urls }: BodyContext) {
  const references = urls("reference")
  return {
    ...(references.length
      ? { images: references.map((url) => ({ image_url: url })) }
      : {}),
    prompt,
    model: `gpt-image-2.5-${String(settings.variant)}`,
    quality: settings.quality,
    size: settings.size,
    moderation: settings.moderation,
  }
}

export const gptImage2 = defineModel({
  id: "gpt-image-2",
  surface: "image",
  label: "GPT Image 2",
  family: "gpt-image",
  provider: "OpenAI",
  platform: "openai",
  status: "live",
  description:
    "OpenAI's image model with strong prompt following, clean typography and instruction-based edits.",
  bestFor:
    "Images that must say exactly what you wrote: labels, signs and UI mockups, and edits described in plain language.",
  category: "DESIGN",
  tabs: ["create", "edit"],
  order: 42,
  aliases: ["GPT Image", "OpenAI image", "gpt-image-2"],
  sources: [
    {
      kind: "docs",
      url: "https://developers.openai.com/api/reference/resources/images/methods/generate",
    },
    {
      kind: "docs",
      url: "https://developers.openai.com/api/reference/resources/images/methods/edit",
    },
  ],
  settings: {
    quality: {
      type: "enum",
      values: ["low", "medium", "high"],
      default: "medium",
      labels: { low: "Low", medium: "Medium", high: "High" },
    },
    size: {
      type: "enum",
      values: ["1024x1024", "1536x1024", "1024x1536"],
      default: "1024x1024",
      labels: {
        "1024x1024": "Square",
        "1536x1024": "Landscape",
        "1024x1536": "Portrait",
      },
      label: "Size",
    },
    // Only users with mature content on see it (decision 13.31); everyone
    // else sends "auto", and the server refuses "low" from them.
    moderation: {
      type: "enum",
      values: ["auto", "low"],
      default: "auto",
      labels: { auto: "Standard", low: "Relaxed" },
      description:
        "Relaxed asks OpenAI for its less restrictive filtering. OpenAI still blocks disallowed content.",
      advanced: true,
    },
  },
  workflows: [
    {
      id: "edit",
      label: "Edit",
      path: "openai/gpt-image-2/images/edits",
      media: {
        reference: {
          field: "images",
          max: 4,
          formats: ["png", "jpg", "jpeg", "webp"],
        },
      },
      requiredRoles: ["reference"],
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["quality", "size", "moderation"],
      body: imagesBody,
    },
    {
      id: "generate",
      label: "Generate",
      path: "openai/gpt-image-2/images/generations",
      media: {},
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["quality", "size", "moderation"],
      body: imagesBody,
    },
  ],
})

export const gptImage25 = defineModel({
  id: "gpt-image-2.5",
  surface: "image",
  label: "GPT Image 2.5",
  family: "gpt-image",
  provider: "OpenAI",
  platform: "openai",
  status: "live",
  badges: ["NEW"],
  description:
    "OpenAI's newest image model, in two variants: Flare for fast everyday images and Sunburst for precise edits, with quality up to Max.",
  bestFor:
    "Detailed images and exact edits where text, layout and small details have to be right.",
  category: "DESIGN",
  tabs: ["create", "edit"],
  order: 42,
  aliases: [
    "GPT Image 2.5",
    "GPT Image Flare",
    "GPT Image Sunburst",
    "gpt-image-2.5",
  ],
  sources: [
    {
      kind: "docs",
      url: "https://developers.openai.com/api/docs/models/gpt-image-2.5-flare",
    },
    {
      kind: "docs",
      url: "https://developers.openai.com/api/docs/guides/image-generation",
    },
  ],
  settings: {
    variant: {
      type: "enum",
      values: ["flare", "sunburst"],
      default: "flare",
      labels: { flare: "Flare (fast)", sunburst: "Sunburst (precise edits)" },
      label: "Variant",
    },
    quality: {
      type: "enum",
      values: ["low", "medium", "high", "xhigh", "max"],
      default: "medium",
      labels: {
        low: "Low",
        medium: "Medium",
        high: "High",
        xhigh: "Extra high",
        max: "Max",
      },
    },
    size: {
      type: "enum",
      values: ["1024x1024", "1536x1024", "1024x1536"],
      default: "1024x1024",
      labels: {
        "1024x1024": "Square",
        "1536x1024": "Landscape",
        "1024x1536": "Portrait",
      },
      label: "Size",
    },
    // Mature-only, as for GPT Image 2 (decision 13.31).
    moderation: {
      type: "enum",
      values: ["auto", "low"],
      default: "auto",
      labels: { auto: "Standard", low: "Relaxed" },
      description:
        "Relaxed asks OpenAI for its less restrictive filtering. OpenAI still blocks disallowed content.",
      advanced: true,
    },
  },
  workflows: [
    {
      id: "edit",
      label: "Edit",
      path: "openai/gpt-image-2.5/images/edits",
      media: {
        reference: {
          field: "images",
          max: 4,
          formats: ["png", "jpg", "jpeg", "webp"],
        },
      },
      requiredRoles: ["reference"],
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["variant", "quality", "size", "moderation"],
      body: images25Body,
    },
    {
      id: "generate",
      label: "Generate",
      path: "openai/gpt-image-2.5/images/generations",
      media: {},
      prompt: { required: true, maxLength: 4000 },
      params: {},
      uses: ["variant", "quality", "size", "moderation"],
      body: images25Body,
    },
  ],
})

const models = [gptImage2, gptImage25]
export default models
