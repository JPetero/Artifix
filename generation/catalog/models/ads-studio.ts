// Ads Studio (Higgsfield), docs family `ads-studio`, 1 workflow, Live:
//   https://docs.higgsfield.ai/docs/models/ads-studio/generate
// An Image entry under Create (decisions 13.9): the prompt is the brief;
// niche, target audience and copy language are text settings; batch_size runs
// 1–8 and up to 10 product images are accepted. The schema has
// `additionalProperties: false`, so only its seven fields are sent. One
// request returns indexed `images[]` plus `errors[]` for failed slots.
import { defineModel } from "../defaults"
import { list, snakeParams } from "../mappers"

export const adsStudio = defineModel({
  id: "ads-studio",
  surface: "image",
  label: "Ads Studio",
  family: "ads-studio",
  provider: "Higgsfield",
  status: "live",
  description:
    "Writes and renders up to eight different ad concepts from a single product brief.",
  bestFor:
    "Exploring several ad angles at once for social or display placements, guided by audience, niche, copy language and optional product photos.",
  category: "MARKETING",
  tabs: ["create"],
  order: 6,
  // No icon: the Higgsfield mark never appears in the UI (decisions 13.22).
  sources: [
    {
      kind: "docs",
      url: "https://docs.higgsfield.ai/docs/models/ads-studio/generate",
    },
  ],
  settings: {
    // No `auto` (usage notes).
    aspectRatio: {
      type: "enum",
      values: [
        "1:1",
        "4:5",
        "5:4",
        "16:9",
        "9:16",
        "4:3",
        "3:4",
        "21:9",
        "3:2",
        "2:3",
        "2:1",
        "1:2",
        "3:1",
        "1:3",
      ],
      default: "1:1",
    },
    // Each concept renders one image.
    batchSize: {
      type: "range",
      label: "Ad concepts",
      min: 1,
      max: 8,
      default: 1,
    },
    niche: {
      type: "text",
      maxLength: 1000,
      placeholder: "Product category or market",
    },
    targetAudience: {
      type: "text",
      maxLength: 2000,
      placeholder: "Who the ads are for",
    },
    // Free text, not an enum (model-catalog §4.2).
    language: {
      type: "text",
      label: "Copy language",
      maxLength: 80,
      placeholder: "Language of the ad copy",
    },
  },
  workflows: [
    {
      id: "generate",
      label: "Generate ads",
      path: "higgsfield/ads-studio/v1.0",
      // Directly downloadable http(s) URLs (usage notes); R2 URLs qualify.
      media: { reference: list("image_urls", 10) },
      // The brief: 1–8,000 characters with non-whitespace (trimmed).
      prompt: { required: true, maxLength: 8000 },
      params: snakeParams(
        "niche",
        "language",
        "batchSize",
        "aspectRatio",
        "targetAudience"
      ),
    },
  ],
})

const models = [adsStudio]
export default models
