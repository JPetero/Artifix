// Seedance 2.0 (ByteDance), docs family `seedance-2`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/seedance-2/text-to-video
//   https://docs.higgsfield.ai/docs/models/seedance-2/image-to-video
//   https://docs.higgsfield.ai/docs/models/seedance-2/reference-to-video
// Picker: "Seedance 2.0" in Create Video, with Text / Frames and References
// routed as in Seedance 2.5 (model-catalog §4.1 row 12, §4.4). Every endpoint
// has additionalProperties: false and none has bitrate_mode, genre, mode or
// output_format.
//
// Template-only (decisions 4.3, 13.11; model-catalog §6.1): the Studio
// template's "Seedance 2.0 Fast" and "Seedance 2.0 Mini" submit to
// bytedance/seedance-2.0/{fast,mini}/*, which no docs page or console record
// documents. They keep the template's paths and 480p/720p resolutions here
// as evidence, and stay out of the picker and off the server
// (UNVERIFIED_MODEL_IDS, status "template-only") until POST /estimate and a
// schema source confirm them.
import { defineModel } from "../defaults"
import { frames, list, snakeParams } from "../mappers"
import { SEEDANCE_ASPECT } from "../tokens"
import type { ModelSource, SettingField, Workflow } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/seedance-2"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})
const TEMPLATE: ModelSource = {
  kind: "template",
  url: "https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/seedance-2.ts",
}

const settings = {
  aspectRatio: { type: "enum", values: SEEDANCE_ASPECT, default: "16:9" },
  duration: { type: "range", min: 4, max: 15, default: 5, unit: "s" },
  // Native 4K is why 2.0 stays next to 2.5; 720p is the API default.
  resolution: {
    type: "enum",
    values: ["480p", "720p", "1080p", "4k"],
    default: "720p",
    labels: { "4k": "4K" },
  },
  generateAudio: { type: "boolean", default: true },
} satisfies Record<string, SettingField>

const common = snakeParams("duration", "resolution", "generateAudio")

/** The three Seedance 2.0 workflows under one path prefix. */
function workflows(prefix: string): [Workflow, Workflow, Workflow] {
  return [
    {
      id: "image-to-video",
      label: "Image to video",
      path: `${prefix}/image-to-video`,
      mode: "frames",
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      // Optional; framing follows image_url, so there is no aspect_ratio.
      prompt: { required: false },
      params: common,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: `${prefix}/text-to-video`,
      mode: "frames",
      media: {},
      prompt: { required: true },
      params: { ...common, ...snakeParams("aspectRatio") },
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: `${prefix}/reference-to-video`,
      mode: "references",
      // Reference videos are trimmed to 15 s; reference audio is normalized
      // to 2–15 s per file and 15 s in total by the API.
      media: {
        reference: list("image_urls", 9),
        video: list("video_urls", 3),
        audio: list("audio_urls", 3),
      },
      // image_urls or video_urls must be non-empty: audio alone is rejected,
      // unlike Seedance 2.5 (schema if/else, usage notes).
      requireAnyOf: ["reference", "video"],
      prompt: { required: false },
      params: { ...common, ...snakeParams("aspectRatio") },
    },
  ]
}

const mediaModes = [
  { id: "frames", label: "Text / Frames" },
  { id: "references", label: "References" },
]

const meta = {
  surface: "video",
  family: "seedance-2",
  provider: "ByteDance",
  icon: "seedance",
  tabs: ["create"],
  mediaModes,
} as const

export const seedance2 = defineModel({
  ...meta,
  id: "seedance-2",
  label: "Seedance 2.0",
  status: "live",
  description:
    "The previous Seedance generation, kept for its native 4K tier: 4–15 s clips with built-in sound from a prompt, a start/end frame pair, or up to 9 images, 3 videos and 3 audio clips as references.",
  bestFor:
    "Shots that need native 4K output, or frame-anchored and reference-guided clips up to 15 s when 2.5's 1080p ceiling is not enough.",
  badges: ["4K", "AUDIO"],
  category: "CINEMATIC",
  order: 20,
  sources: [
    docs("text-to-video"),
    docs("image-to-video"),
    docs("reference-to-video"),
  ],
  settings,
  workflows: workflows("bytedance/seedance-2.0"),
})

// The template's tiers: 480p | 720p only, otherwise the 2.0 shape.
const templateSettings = {
  ...settings,
  resolution: { type: "enum", values: ["480p", "720p"], default: "720p" },
} satisfies Record<string, SettingField>

export const seedance2Fast = defineModel({
  ...meta,
  id: "seedance-2-fast",
  label: "Seedance 2.0 Fast",
  status: "template-only",
  description:
    "A quicker Seedance 2.0 tier at 480p or 720p, taken from the Studio template. Its paths are not documented yet, so it stays hidden until we confirm them.",
  bestFor:
    "Cheaper Seedance 2.0 drafts, once the tier is confirmed for our account.",
  category: "FAST",
  order: 21,
  sources: [TEMPLATE],
  settings: templateSettings,
  workflows: workflows("bytedance/seedance-2.0/fast"),
})

export const seedance2Mini = defineModel({
  ...meta,
  id: "seedance-2-mini",
  label: "Seedance 2.0 Mini",
  status: "template-only",
  description:
    "A lighter Seedance 2.0 variant at 480p or 720p, taken from the Studio template. Its paths are not documented yet, so it stays hidden until we confirm them.",
  bestFor:
    "Low-cost Seedance 2.0 clips, once the variant is confirmed for our account.",
  category: "GENERAL",
  order: 22,
  sources: [TEMPLATE],
  settings: templateSettings,
  workflows: workflows("bytedance/seedance-2.0/mini"),
})

const models = [seedance2, seedance2Fast, seedance2Mini]
export default models
