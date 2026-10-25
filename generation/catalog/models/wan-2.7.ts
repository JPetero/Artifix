// Wan 2.7 (Alibaba), docs family `wan-2-7`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/wan-2-7/text-to-video
//   https://docs.higgsfield.ai/docs/models/wan-2-7/image-to-video
//   https://docs.higgsfield.ai/docs/models/wan-2-7/reference-to-video
// Picker: "Wan 2.7" in Create Video with Text / Frames (each with optional
// driving audio) and References (model-catalog §4.1 row 21, §4.4). The text
// and image schemas carry a copy-pasted "Wan 2.6 Playground" title; the paths
// and fields are Wan 2.7's.
import { defineModel } from "../defaults"
import { frames, list, single, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/wan-2-7"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})
const PATH = "wan/v2.7"

const settings = {
  // Text-to-video's list; image-to-video has no aspect_ratio, and
  // reference-to-video takes 16:9 or 9:16 only (overridden below).
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    default: "16:9",
  },
  duration: { type: "range", min: 2, max: 15, default: 5, unit: "s" },
  resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  promptExtend: {
    type: "boolean",
    label: "Expand prompt",
    description: "Let the model rewrite and extend your prompt first.",
    default: false,
    advanced: true,
  },
  negativePrompt: {
    type: "text",
    label: "Negative prompt",
    placeholder: "What to keep out of the video",
    advanced: true,
  },
  seed: { type: "seed", min: 1, max: 2147483646, advanced: true },
} satisfies Record<string, SettingField>

const common = snakeParams(
  "duration",
  "resolution",
  "promptExtend",
  "negativePrompt",
  "seed"
)
const aspect = snakeParams("aspectRatio")
// Driving audio for text and image-to-video (usage notes).
const audio = { audio: single("audio_url") }

export const wan27 = defineModel({
  id: "wan-2.7",
  surface: "video",
  family: "wan-2-7",
  provider: "Alibaba",
  status: "live",
  icon: "wan",
  label: "Wan 2.7",
  description:
    "Wan 2.7 adds first/last-frame control, audio-driven clips and mixed image-plus-video references (up to five) for videos of 2–15 s.",
  bestFor:
    "Matching motion to a supplied voice or music track, bridging two keyframes, and keeping a subject consistent from a few references.",
  category: "GENERAL",
  tabs: ["create"],
  order: 52,
  sources: [
    docs("text-to-video"),
    docs("image-to-video"),
    docs("reference-to-video"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Frames" },
    { id: "references", label: "References" },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: `${PATH}/image-to-video`,
      mode: "frames",
      media: { ...frames("image_url", "end_image_url"), ...audio },
      requiredRoles: ["start"],
      // Optional here; omitted when blank.
      prompt: { required: false },
      params: common,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: `${PATH}/text-to-video`,
      mode: "frames",
      media: audio,
      prompt: { required: true },
      params: { ...common, ...aspect },
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: `${PATH}/reference-to-video`,
      mode: "references",
      // Usage notes: at least one non-empty array, and at most 5 images and
      // videos combined. The schema sets no maxItems; the notes are stricter.
      media: {
        reference: list("image_urls", 5),
        video: list("video_urls", 5),
      },
      requireAnyOf: ["reference", "video"],
      maxTotal: 5,
      prompt: { required: true },
      params: { ...common, ...aspect },
      settings: {
        duration: { ...settings.duration, max: 10 },
        aspectRatio: { ...settings.aspectRatio, values: ["16:9", "9:16"] },
      },
    },
  ],
})

export default wan27
