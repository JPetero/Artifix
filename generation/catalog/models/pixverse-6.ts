// PixVerse V6 (PixVerse), docs family `pixverse-v6`, 2 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/pixverse-v6/image-to-video
//   https://docs.higgsfield.ai/docs/models/pixverse-v6/text-to-video
// Picker: "PixVerse V6" in Create Video (model-catalog §4.1 row 31, §4.4). A
// start frame (± end frame) routes to image-to-video. The template sent
// `aspect_ratio` to image-to-video, which rejects it.
import { defineModel } from "../defaults"
import { frames, snakeParams } from "../mappers"
import type { ModelSource, PromptRule, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/pixverse-v6"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const settings = {
  // Text-to-video only.
  aspectRatio: {
    type: "enum",
    values: ["16:9", "4:3", "1:1", "3:4", "9:16"],
    default: "16:9",
  },
  // The schema takes any number from 1 to 15; we offer whole seconds.
  duration: { type: "range", min: 1, max: 15, default: 5, unit: "s" },
  resolution: {
    type: "enum",
    values: ["360p", "540p", "720p", "1080p"],
    default: "720p",
  },
  generateAudio: { type: "boolean", default: true },
  // 1–2,048 characters; omitted when blank.
  negativePrompt: {
    type: "text",
    minLength: 1,
    maxLength: 2048,
    advanced: true,
  },
  // No default; an empty seed is omitted (rule 3).
  seed: { type: "seed", min: 0, max: 2_147_483_647, advanced: true },
} satisfies Record<string, SettingField>

const common = snakeParams(
  "duration",
  "resolution",
  "generateAudio",
  "negativePrompt",
  "seed"
)
const prompt: PromptRule = { required: true, maxLength: 5000 }

export const pixverse6 = defineModel({
  id: "pixverse-6",
  label: "PixVerse V6",
  surface: "video",
  family: "pixverse-v6",
  provider: "PixVerse",
  status: "live",
  description:
    "PixVerse's sixth-generation model for text-driven or frame-anchored clips, with an audio toggle, a negative prompt and an optional seed for repeatable results.",
  bestFor:
    "Flexible 1–15 s social clips from 360p to 1080p, including start-to-end-frame transitions.",
  aliases: ["PixVerse 6"],
  badges: ["AUDIO"],
  category: "GENERAL",
  tabs: ["create"],
  icon: "pixverse",
  order: 76,
  sources: [docs("image-to-video"), docs("text-to-video")],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "pixverse/v6/image-to-video",
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      prompt,
      // No aspect ratio: framing comes from the image, and the schema
      // (additionalProperties: false) rejects one.
      params: common,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "pixverse/v6/text-to-video",
      media: {},
      prompt,
      params: { ...common, ...snakeParams("aspectRatio") },
    },
  ],
})

const models = [pixverse6]
export default models
