// Kling Omni (Kling), docs family `kling-omni`, 4 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-omni/first-last-frame
//   https://docs.higgsfield.ai/docs/models/kling-omni/image-reference
//   https://docs.higgsfield.ai/docs/models/kling-omni/video-reference
//   https://docs.higgsfield.ai/docs/models/kling-omni/video-edit
// Picker: "Kling Omni" in Create Video (Text / Frames and References) and
// "Kling Omni Edit" in Edit Video (model-catalog §4.1 rows 18 and 34, §4.4).
// It replaces the template's `kling-o1` ("Kling O1 (Omni)"), which covered
// first-last-frame only; the template and live names are search aliases
// (decisions 4.7). Routing is the same as Kling O3: a start frame (± end) →
// first-last-frame; one reference clip → video-reference; reference images,
// or a prompt alone → image-reference.
//
// No sound, multi-shot or 4k on any Omni endpoint. `elements` stay hidden
// (decisions 4.10). The video-reference schema nests a stray `mode` object
// inside `duration`; it is ignored and the top-level `mode` is used.
import { defineModel } from "../defaults"
import { frames, list, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-omni"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const settings = {
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1"],
    default: "16:9",
  },
  // Integer 3–10 on image-reference and video-reference.
  duration: { type: "range", min: 3, max: 10, default: 5, unit: "s" },
  // The API's `mode`, std | pro, default pro on every Omni endpoint.
  quality: {
    type: "enum",
    label: "Quality",
    values: ["std", "pro"],
    default: "pro",
    labels: { std: "Standard", pro: "Pro" },
  },
} satisfies Record<string, SettingField>

// first-last-frame: an integer enum, 5 | 10, sent as a JSON number (rule 5).
const frameDuration = {
  type: "enum",
  values: ["5", "10"],
  default: "5",
  integer: true,
  labels: { "5": "5s", "10": "10s" },
} satisfies SettingField

// Required on every endpoint; longer than 2,500 characters is truncated, so
// we stop there (rule 7).
const prompt = { required: true, maxLength: 2500 }
const clip = { quality: "mode", ...snakeParams("duration", "aspectRatio") }
// image-reference documents no image_urls cap; video-reference and video-edit
// allow 4, so 4 is the family's documented cap there too (decision).
const referenceImages = list("image_urls", 4)

const meta = {
  surface: "video",
  family: "kling-omni",
  provider: "Kling",
  status: "live",
  icon: "kling",
} as const

export const klingOmni = defineModel({
  ...meta,
  id: "kling-omni",
  label: "Kling Omni",
  aliases: ["Kling O1", "Kling O1 (Omni)", "Kling Omni 1"],
  description:
    "Kling's earlier Omni (O1) model for short, reference-guided clips: move from a start frame toward an optional end frame, steer a 3–10 s clip with reference images or a prompt alone, or follow a reference video, in Standard or Pro quality.",
  bestFor:
    "3–10 s clips anchored to reference images or a reference video, and simple start-to-end-frame transitions.",
  category: "EDIT",
  tabs: ["create"],
  order: 37,
  sources: [
    docs("first-last-frame"),
    docs("image-reference"),
    docs("video-reference"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Frames" },
    { id: "references", label: "References" },
  ],
  settings,
  workflows: [
    {
      id: "first-last-frame",
      label: "First and last frame",
      path: "kling-video/omni/first-last-frame",
      mode: "frames",
      // The end-frame field is last_frame_url here (rule 8).
      media: frames("first_frame_url", "last_frame_url"),
      requiredRoles: ["start"],
      prompt,
      params: clip,
      settings: { duration: frameDuration },
    },
    {
      // A prompt with no media: image-reference with no images is
      // schema-valid (model-catalog §4.4, open question §8.9).
      id: "prompt-only",
      label: "Prompt only",
      path: "kling-video/omni/image-reference",
      mode: "frames",
      media: {},
      prompt,
      params: clip,
    },
    {
      id: "video-reference",
      label: "Video reference",
      path: "kling-video/omni/video-reference",
      mode: "references",
      // Exactly one reference clip, plus up to 4 images.
      media: { video: list("video_urls", 1), reference: referenceImages },
      requiredRoles: ["video"],
      prompt,
      params: clip,
    },
    {
      id: "image-reference",
      label: "Image reference",
      path: "kling-video/omni/image-reference",
      mode: "references",
      media: { reference: referenceImages },
      prompt,
      params: clip,
    },
  ],
})

export const klingOmniEdit = defineModel({
  ...meta,
  id: "kling-omni-edit",
  label: "Kling Omni Edit",
  description:
    "Rework an existing 3–10 s clip with Kling Omni: a prompt and up to 4 reference images guide the change, and the result keeps the source's length.",
  bestFor:
    "Quick prompt-driven rework of short clips in Standard or Pro quality.",
  category: "EDIT",
  tabs: ["edit"],
  order: 13,
  sources: [docs("video-edit")],
  settings: { quality: settings.quality },
  workflows: [
    {
      id: "video-edit",
      label: "Video edit",
      path: "kling-video/omni/video-edit",
      // One source clip (3–10 s, ≤200 MB) as a one-item array, plus up to 4
      // images. No duration or aspect: the output follows the source.
      media: { source: list("video_urls", 1), reference: referenceImages },
      requiredRoles: ["source"],
      prompt,
      params: { quality: "mode" },
    },
  ],
})

const models = [klingOmni, klingOmniEdit]
export default models
