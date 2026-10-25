// Grok Imagine Video 1.5 (xAI), docs family `grok-video-1-5`, 1 workflow, Live:
//   https://docs.higgsfield.ai/docs/models/grok-video-1-5/reference-to-video
// Picker: "Grok Imagine Video 1.5" in Create Video (model-catalog §4.1 row 26,
// §4.4). One endpoint with three request shapes that must not be combined
// (usage notes): text only, one first frame (`image_url`), or references
// (`image_urls` plus an optional `audio_url`). Each shape is a workflow on the
// same path. There is no video input and no audio-generation field.
import { defineModel } from "../defaults"
import { list, single, snakeParams } from "../mappers"
import type { PromptRule, SettingField, Workflow } from "../types"

const PATH = "xai/grok-imagine-video/v1.5/reference-to-video"
// Images must decode as JPEG, PNG, WebP or GIF; SVG and XML are refused.
const IMAGE_FORMATS = ["jpg", "jpeg", "png", "webp", "gif"] as const

const settings = {
  aspectRatio: {
    type: "enum",
    values: ["auto", "1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
    default: "auto",
    labels: { auto: "Auto" },
  },
  duration: { type: "range", min: 1, max: 15, default: 5, unit: "s" },
  // The API default is 480p.
  resolution: {
    type: "enum",
    values: ["480p", "720p", "1080p"],
    default: "480p",
  },
} satisfies Record<string, SettingField>

const params = snakeParams("aspectRatio", "duration", "resolution")
// Required; no documented length limit.
const prompt: PromptRule = { required: true }

const firstFrame: Workflow = {
  id: "image-to-video",
  label: "First frame",
  path: PATH,
  mode: "frames",
  media: { start: single("image_url", IMAGE_FORMATS) },
  requiredRoles: ["start"],
  prompt,
  params,
}

const textOnly: Workflow = {
  id: "text-to-video",
  label: "Text to video",
  path: PATH,
  mode: "frames",
  media: {},
  prompt,
  params,
}

const references: Workflow = {
  id: "reference-to-video",
  label: "Reference to video",
  path: PATH,
  mode: "references",
  media: {
    reference: list("image_urls", 7, IMAGE_FORMATS),
    audio: single("audio_url"),
  },
  // Whether `audio_url` alone is accepted is undocumented (the skill says
  // audio needs an image), so References needs at least one image.
  requiredRoles: ["reference"],
  prompt,
  params,
  settings: {
    // The API rejects 1080p whenever image_urls or audio_url is sent, although
    // the shared schema lists it; a mode change resets it to 480p.
    resolution: { type: "enum", values: ["480p", "720p"], default: "480p" },
  },
}

export const grokImagineVideo15 = defineModel({
  id: "grok-imagine-video-1.5",
  label: "Grok Imagine Video 1.5",
  surface: "video",
  family: "grok-video-1-5",
  provider: "xAI",
  status: "live",
  description:
    "xAI's video model. It animates a prompt, one opening frame, or up to seven reference images with an optional audio cue.",
  bestFor:
    "Bold, stylized or experimental clips up to 15 s, including scenes guided by several reference images.",
  aliases: ["Grok 1.5", "Grok Imagine 1.5"],
  category: "GENERAL",
  tabs: ["create"],
  icon: "grok",
  order: 71,
  sources: [
    {
      kind: "docs",
      url: "https://docs.higgsfield.ai/docs/models/grok-video-1-5/reference-to-video",
    },
  ],
  mediaModes: [
    { id: "frames", label: "Text / First frame" },
    { id: "references", label: "References" },
  ],
  settings,
  // A first frame routes to its workflow before text only.
  workflows: [firstFrame, textOnly, references],
})

const models = [grokImagineVideo15]
export default models
