// Kling 4.0 (Kling), console family `kling4`, 4 workflows, Console-documented
// (decisions 13.10). There is no docs.higgsfield.ai page; the schemas come
// from the public console model pages, imported into
// docs/console-model-schemas.json:
//   https://open.higgsfield.ai/models/kling-video/v4.0/text-to-video/playground
//   https://open.higgsfield.ai/models/kling-video/v4.0/image-to-video/playground
//   https://open.higgsfield.ai/models/kling-video/v4.0/reference-to-video/playground
//   https://open.higgsfield.ai/models/kling-video/v4.0/video-edit/playground
// Picker: one "Kling 4.0" entry. Create Video holds Text / Frames and
// References; its Video edit mode sits in Edit Video. NEW comes from the live
// video nav, which tags Kling 4.0 as new. There is no sound or 4K field, so no
// AUDIO or 4K badge (decisions 4.7).
//
// Left out on purpose:
// - image-to-video `image_urls` are up to 8 *middle frames* (keyframes between
//   the first and end frame, not references). The contract has no middle-frame
//   role, and mapping them to `reference` would mix frames and references
//   (rule 8), so they wait for a core role.
// - `elements`, `image_url` and `end_image_url` on reference-to-video and
//   video-edit are in the schemas but hidden in the console UI and missing from
//   the parameter tables ("use only the parameters documented for this
//   endpoint"). Kling elements stay hidden anyway (decisions 4.10).
import { defineModel } from "../defaults"
import { frames, list, single, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const CONSOLE = "https://open.higgsfield.ai/models/kling-video/v4.0"
const consolePage = (endpoint: string): ModelSource => ({
  kind: "console",
  url: `${CONSOLE}/${endpoint}/playground`,
})

const settings = {
  // reference-to-video and video-edit: four ratios plus adaptive (default).
  aspectRatio: {
    type: "enum",
    values: ["21:9", "16:9", "9:16", "1:1", "adaptive"],
    default: "adaptive",
    labels: { adaptive: "Adaptive" },
  },
  // Integer 3–30 s, default 10, on all four endpoints.
  duration: { type: "range", min: 3, max: 30, default: 10, unit: "s" },
  resolution: { type: "enum", values: ["720p", "1080p"], default: "1080p" },
} satisfies Record<string, SettingField>

// text-to-video: the same four ratios without adaptive, default 16:9.
const textAspectRatio = {
  type: "enum",
  values: ["21:9", "16:9", "9:16", "1:1"],
  default: "16:9",
} satisfies SettingField

const common = snakeParams("duration", "resolution")
// Reference images (≤10) and reference videos (≤5) guide the content; they
// are not frames, and video_urls never replaces the edit source.
const references = {
  reference: list("image_urls", 10),
  video: list("video_urls", 5),
}

export const kling4 = defineModel({
  id: "kling-4",
  surface: "video",
  family: "kling4",
  provider: "Kling",
  status: "console",
  icon: "kling",
  label: "Kling 4.0",
  description:
    "Kling's 4.0 video model: 3–30 s clips at 720p or 1080p from a prompt, from a first frame with an optional end frame, or from up to 10 reference images and 5 reference videos. In Edit Video it reworks an existing clip from a prompt, with optional image and video references.",
  bestFor:
    "Long single takes of up to 30 s, including 21:9 widescreen, first-to-end-frame animation, and reference-guided rework of footage you already have.",
  badges: ["NEW"],
  category: "GENERAL",
  tabs: ["create", "edit"],
  order: 25,
  sources: [
    consolePage("text-to-video"),
    consolePage("image-to-video"),
    consolePage("reference-to-video"),
    consolePage("video-edit"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Frames", tab: "create" },
    { id: "references", label: "References", tab: "create" },
    { id: "edit", label: "Video edit", tab: "edit" },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "kling-video/v4.0/image-to-video",
      mode: "frames",
      // Kling 4.0 names its end frame end_image_url (not Kling 3.0's
      // last_image_url); the first frame is required even with an end frame.
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      // "May be omitted"; there is no aspect_ratio, framing follows the frames.
      prompt: { required: false },
      params: common,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "kling-video/v4.0/text-to-video",
      mode: "frames",
      media: {},
      prompt: { required: true },
      params: { ...common, ...snakeParams("aspectRatio") },
      settings: { aspectRatio: textAspectRatio },
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: "kling-video/v4.0/reference-to-video",
      mode: "references",
      media: references,
      // "A prompt alone is insufficient": at least one non-empty image_urls or
      // video_urls list, and a non-empty prompt.
      requireAnyOf: ["reference", "video"],
      prompt: { required: true },
      params: { ...common, ...snakeParams("aspectRatio") },
    },
    {
      id: "video-edit",
      label: "Video edit",
      path: "kling-video/v4.0/video-edit",
      mode: "edit",
      // video_url is the source (@video_1); reference videos start at @video_2.
      media: { source: single("video_url"), ...references },
      requiredRoles: ["source"],
      prompt: { required: true },
      // duration is the requested output length, not copied from the source.
      params: { ...common, ...snakeParams("aspectRatio") },
    },
  ],
})

const models = [kling4]
export default models
