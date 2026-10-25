// Grok Image 2.0 (xAI), docs family `grok-image-2`, 1 workflow, Live:
//   https://docs.higgsfield.ai/docs/models/grok-image-2/generate-and-edit
// One path for both jobs: no references = text-to-image, 1–10 = edit. One
// image per request; the prompt is required even with references. The id
// stays the template's `grok-imagine-2` so saved runs and preferences keep
// working; "Grok Imagine 2.0" is a search alias (decisions 4.7).
import { defineModel } from "../defaults"
import { list, snakeParams } from "../mappers"

export const grokImage2 = defineModel({
  id: "grok-imagine-2",
  surface: "image",
  label: "Grok Image 2.0",
  family: "grok-image-2",
  provider: "xAI",
  status: "live",
  description:
    "xAI image model for punchy, stylized generations and multi-image edits.",
  bestFor:
    "Bold, high-contrast or anime-leaning looks, and edits that combine up to ten reference images.",
  category: "GENERAL",
  tabs: ["create", "edit"],
  icon: "grok",
  order: 7,
  aliases: ["Grok Imagine 2.0"],
  sources: [
    {
      kind: "docs",
      url: "https://docs.higgsfield.ai/docs/models/grok-image-2/generate-and-edit",
    },
  ],
  settings: {
    quality: {
      type: "enum",
      values: ["low", "medium"],
      default: "medium",
      labels: { low: "Low", medium: "Medium" },
    },
    resolution: {
      type: "enum",
      values: ["1k", "2k"],
      default: "1k",
      labels: { "1k": "1K", "2k": "2K" },
    },
    aspectRatio: {
      type: "enum",
      values: [
        "auto",
        "1:1",
        "1:2",
        "2:1",
        "3:2",
        "2:3",
        "4:3",
        "3:4",
        "16:9",
        "9:16",
      ],
      default: "auto",
      labels: { auto: "Auto" },
    },
  },
  workflows: [
    {
      id: "generate-and-edit",
      label: "Generate and edit",
      path: "xai/grok-imagine-image-2.0",
      media: { reference: list("image_urls", 10) },
      prompt: { required: true },
      params: snakeParams("quality", "resolution", "aspectRatio"),
    },
  ],
})

const models = [grokImage2]
export default models
