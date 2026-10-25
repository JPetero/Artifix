// Seedance 2.5 (ByteDance), docs family `seedance-2-5`, 5 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/seedance-2-5/text-to-video
//   https://docs.higgsfield.ai/docs/models/seedance-2-5/image-to-video
//   https://docs.higgsfield.ai/docs/models/seedance-2-5/reference-to-video
//   https://docs.higgsfield.ai/docs/models/seedance-2-5/video-extend
//   https://docs.higgsfield.ai/docs/models/seedance-2-5/video-edit
// Picker: "Seedance 2.5" in Create Video (Text / Frames, References, and the
// Extend Video sub-mode, decision 4.5) and "Seedance 2.5 Edit" in Edit Video
// (model-catalog §4.1 rows 11 and 32, §4.4).
import { defineModel } from "../defaults"
import { frames, list, single, snakeParams } from "../mappers"
import { SEEDANCE_ASPECT } from "../tokens"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/seedance-2-5"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const settings = {
  aspectRatio: { type: "enum", values: SEEDANCE_ASPECT, default: "16:9" },
  duration: { type: "range", min: 4, max: 30, default: 5, unit: "s" },
  // 720p is the API default and the cheaper tier (decision 13.12).
  resolution: {
    type: "enum",
    values: ["480p", "720p", "1080p"],
    default: "720p",
  },
  generateAudio: { type: "boolean", default: true },
  bitrateMode: {
    type: "enum",
    label: "Bitrate",
    values: ["standard", "high"],
    default: "high",
    labels: { standard: "Standard", high: "High" },
  },
  // Declared on text-to-video only.
  outputFormat: {
    type: "enum",
    values: ["mp4", "mov"],
    default: "mp4",
    labels: { mp4: "MP4", mov: "MOV" },
    advanced: true,
  },
} satisfies Record<string, SettingField>

const common = snakeParams("duration", "resolution", "bitrateMode")
const audio = { generateAudio: "generate_audio" }
const references = {
  reference: list("image_urls", 30),
  video: list("video_urls", 10),
  audio: list("audio_urls", 10),
}
// Usage notes (edit, extend): the source video counts toward the 10-video
// limit, so at most 9 more video_urls, and 50 items in total. The schema's
// maxItems is 10; the notes are stricter, so we follow them.
const sourceReferences = {
  source: single("video_url"),
  video: list("video_urls", 9),
  reference: list("image_urls", 30),
  audio: list("audio_urls", 10),
}

const meta = {
  surface: "video",
  family: "seedance-2-5",
  provider: "ByteDance",
  status: "live",
  icon: "seedance",
} as const

export const seedance25 = defineModel({
  ...meta,
  id: "seedance-2.5",
  label: "Seedance 2.5",
  description:
    "ByteDance's current flagship Seedance: 4–30 s clips with built-in sound from a prompt, a start/end frame pair, or up to 30 images, 10 videos and 10 audio clips as references, plus extending existing footage.",
  bestFor:
    "The default choice for serious motion and cinematic work: long takes up to 30 s, multimodal reference control and clip extension at up to 1080p.",
  badges: ["NEW", "TOP", "AUDIO"],
  category: "GENERAL",
  tabs: ["create"],
  order: 10,
  sources: [
    docs("text-to-video"),
    docs("image-to-video"),
    docs("reference-to-video"),
    docs("video-extend"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Frames" },
    { id: "references", label: "References" },
    { id: "extend", label: "Extend Video" },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "bytedance/seedance-2.5/image-to-video",
      mode: "frames",
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      // Optional; framing follows image_url, so there is no aspect_ratio.
      prompt: { required: false },
      params: { ...common, ...audio },
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "bytedance/seedance-2.5/text-to-video",
      mode: "frames",
      media: {},
      prompt: { required: true },
      params: {
        ...common,
        ...audio,
        ...snakeParams("aspectRatio", "outputFormat"),
      },
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: "bytedance/seedance-2.5/reference-to-video",
      mode: "references",
      media: references,
      // At least one non-empty array; audio-only is allowed (usage notes).
      requireAnyOf: ["reference", "video", "audio"],
      maxTotal: 50,
      prompt: { required: false },
      params: { ...common, ...audio, ...snakeParams("aspectRatio") },
    },
    {
      id: "video-extend",
      label: "Extend video",
      path: "bytedance/seedance-2.5/video-extend",
      mode: "extend",
      media: sourceReferences,
      requiredRoles: ["source"],
      maxTotal: 50,
      prompt: { required: true },
      params: { ...common, ...audio },
    },
  ],
})

export const seedance25Edit = defineModel({
  ...meta,
  id: "seedance-2.5-edit",
  label: "Seedance 2.5 Edit",
  description:
    "Rework an existing clip with Seedance 2.5: a prompt plus up to 30 images, 9 more videos and 10 audio clips guide the edit, while the source keeps its framing and length.",
  bestFor:
    "Changing footage you already have at up to 1080p, with built-in sound, without reshooting.",
  badges: ["NEW", "TOP", "AUDIO"],
  category: "EDIT",
  tabs: ["edit"],
  order: 11,
  sources: [docs("video-edit")],
  settings: {
    resolution: settings.resolution,
    generateAudio: settings.generateAudio,
    bitrateMode: settings.bitrateMode,
  },
  workflows: [
    {
      id: "video-edit",
      label: "Video edit",
      path: "bytedance/seedance-2.5/video-edit",
      media: sourceReferences,
      requiredRoles: ["source"],
      maxTotal: 50,
      prompt: { required: true },
      // No duration: the output follows the processed source (usage notes).
      params: { ...snakeParams("resolution", "bitrateMode"), ...audio },
    },
  ],
})

const models = [seedance25, seedance25Edit]
export default models
