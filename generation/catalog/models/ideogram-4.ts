// Ideogram 4.0 (Ideogram), docs family `ideogram-4`, 1 endpoint, Live:
//   https://docs.higgsfield.ai/docs/models/ideogram-4/generate
// Text-to-image, or Remix with exactly one image sent as `image_url` (a
// string, not an array), on the same path. The schema has
// `additionalProperties: false`: no `resolution`, no `image_urls`.
// `image_weight` exists only for Remix and is sent once the user sets it.
import { defineModel } from "../defaults"
import { single, snakeParams } from "../mappers"
import type { PromptRule } from "../types"

const prompt: PromptRule = { required: true, minLength: 2, maxLength: 2048 }

export const ideogram4 = defineModel({
  id: "ideogram-4",
  surface: "image",
  label: "Ideogram 4.0",
  family: "ideogram-4",
  provider: "Ideogram",
  status: "live",
  description:
    "Ideogram generator with a speed-versus-quality dial and an optional one-image remix.",
  bestFor:
    "Posters, banners and unusual canvas shapes (23 ratios, from 23:9 to 9:23), and remixing one image with adjustable preservation. Use Turbo for drafts and Quality for finals.",
  category: "DESIGN",
  tabs: ["create", "edit"],
  icon: "ideogram",
  order: 8,
  sources: [
    {
      kind: "docs",
      url: "https://docs.higgsfield.ai/docs/models/ideogram-4/generate",
    },
  ],
  settings: {
    // No `auto`; 1:1 also applies with an input image (usage notes).
    aspectRatio: {
      type: "enum",
      values: [
        "1:1",
        "1:2",
        "2:1",
        "2:3",
        "3:2",
        "4:5",
        "5:4",
        "9:16",
        "16:9",
        "5:8",
        "8:5",
        "3:4",
        "4:3",
        "9:22",
        "22:9",
        "9:23",
        "23:9",
        "3:8",
        "8:3",
        "5:12",
        "12:5",
        "1:3",
        "3:1",
      ],
      default: "1:1",
    },
    // Case-sensitive API values.
    renderingSpeed: {
      type: "enum",
      values: ["TURBO", "DEFAULT", "QUALITY"],
      default: "DEFAULT",
      labels: { TURBO: "Turbo", DEFAULT: "Default", QUALITY: "Quality" },
    },
    // No documented default: omitted until set; 50 is only the slider start.
    imageWeight: {
      type: "range",
      min: 1,
      max: 100,
      default: 50,
      noDefault: true,
      description: "How closely the result keeps the input image.",
    },
  },
  workflows: [
    {
      id: "remix",
      label: "Remix",
      path: "ideogram/v4.0",
      media: { reference: single("image_url") },
      requiredRoles: ["reference"],
      prompt,
      params: snakeParams("aspectRatio", "renderingSpeed", "imageWeight"),
    },
    {
      id: "text-to-image",
      label: "Text to image",
      path: "ideogram/v4.0",
      media: {},
      prompt,
      params: snakeParams("aspectRatio", "renderingSpeed"),
    },
  ],
})

const models = [ideogram4]
export default models
