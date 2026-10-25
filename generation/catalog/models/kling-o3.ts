// Kling O3 (Kling), docs family `kling-o3`, 4 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-o3/first-last-frame
//   https://docs.higgsfield.ai/docs/models/kling-o3/image-reference
//   https://docs.higgsfield.ai/docs/models/kling-o3/video-reference
//   https://docs.higgsfield.ai/docs/models/kling-o3/video-edit
// Picker: "Kling O3" in Create Video (Text / Frames and References) and
// "Kling O3 Edit" in Edit Video (model-catalog §4.1 rows 17 and 33, §4.4).
// Routing: a start frame (± end) → first-last-frame; one reference clip →
// video-reference; reference images, or a prompt alone → image-reference.
// An end frame alone is blocked (first_frame_url is required), and frames
// never mix with references.
//
// Multi-shot on first-last-frame and image-reference: `multi_shots` is a
// switch that is always sent (the schemas'
// `if: { properties: { multi_shots: { const: true } } }` has no `required`,
// so a body without the field would match `then` and need `multi_prompt`).
// While it is on, the shot editor fills `multi_prompt` (1–6 shots, each a
// prompt of at most 512 characters and 1–15 s; the notes reject 0 s shots
// although image-reference's schema allows 0), which the schema then
// requires, and image-reference also takes `shot_type`. The top-level prompt
// stays required ("Always include a non-empty top-level prompt").
//
// Left out on purpose:
// - `elements` (decisions 4.10) and image-reference's `first_frame_url` /
//   `last_frame_url`, which are schema-only and undocumented in the notes.
import { defineModel } from "../defaults"
import { ON_OFF, frames, list, snakeParams } from "../mappers"
import { NONE } from "../types"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-o3"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const QUALITY_LABELS = { std: "Standard", pro: "Pro", "4k": "4K" }

const settings = {
  // No documented default on any O3 endpoint: "Auto" omits it (rule 2).
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1"],
    default: NONE,
    noDefault: true,
  },
  // Integer 3–15 on first-last-frame and image-reference.
  duration: { type: "range", min: 3, max: 15, default: 5, unit: "s" },
  // The API's `mode`. Its default is pro, except on image-reference (std), so
  // it is always sent.
  quality: {
    type: "enum",
    label: "Quality",
    values: ["std", "pro", "4k"],
    default: "pro",
    labels: QUALITY_LABELS,
  },
  // Native audio as the documented strings "on" | "off", default off.
  sound: { type: "boolean", default: false, send: ON_OFF },
  multiShots: { type: "boolean", label: "Multi-shot", default: false },
  // Required while Multi-shot is on (the schemas' `then`).
  multiPrompt: {
    type: "shots",
    label: "Shots",
    minShots: 1,
    maxShots: 6,
    promptMaxLength: 512,
    minDuration: 1,
    maxDuration: 15,
    required: true,
    dependsOn: { key: "multiShots", value: true },
  },
  // image-reference only, and only with Multi-shot (usage notes).
  shotType: {
    type: "enum",
    label: "Shot type",
    values: ["customize", "intelligent"],
    default: "customize",
    labels: { customize: "Customize", intelligent: "Intelligent" },
    dependsOn: { key: "multiShots", value: true },
  },
} satisfies Record<string, SettingField>

// image-reference: same tiers, default std.
const imageReferenceQuality = {
  ...settings.quality,
  default: "std",
} satisfies SettingField
// video-reference: no 4k tier, and 3–10 s.
const videoReferenceSettings = {
  quality: {
    ...settings.quality,
    values: ["std", "pro"],
    labels: { std: "Standard", pro: "Pro" },
  },
  duration: { ...settings.duration, max: 10 },
} satisfies Record<string, SettingField>

// Required everywhere (usage notes: "Always include a non-empty top-level
// prompt"); longer than 2,500 characters is truncated, so we stop there.
const prompt = { required: true, maxLength: 2500 }
const clip = { quality: "mode", ...snakeParams("duration", "aspectRatio") }
const withSound = { ...clip, ...snakeParams("sound") }
const multiShot = snakeParams("multiShots", "multiPrompt")
const imageReferenceShot = { ...multiShot, ...snakeParams("shotType") }
// image-reference documents no image_urls cap; video-reference and video-edit
// allow 4, so 4 is the family's documented cap there too (decision).
const referenceImages = list("image_urls", 4)

const meta = {
  surface: "video",
  family: "kling-o3",
  provider: "Kling",
  status: "live",
  icon: "kling",
} as const

export const klingO3 = defineModel({
  ...meta,
  id: "kling-o3",
  label: "Kling O3",
  aliases: ["Kling 3.0 Omni", "Kling Omni 3"],
  description:
    "Kling's O3 (3.0 Omni) model for directed video: move from a start frame toward an optional end frame, compose a 3–15 s clip around reference images or from a prompt alone, or follow a reference video, with optional native sound and a 4K tier.",
  bestFor:
    "Start-to-end-frame transitions with sound, reference-guided shots and 4K output.",
  badges: ["4K", "AUDIO"],
  category: "CINEMATIC",
  tabs: ["create"],
  order: 36,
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
      path: "kling-video/o3/first-last-frame",
      mode: "frames",
      // The end-frame field is last_frame_url here (rule 8).
      media: frames("first_frame_url", "last_frame_url"),
      requiredRoles: ["start"],
      prompt,
      params: { ...withSound, ...multiShot },
    },
    {
      // A prompt with no media: image-reference with no images is
      // schema-valid (model-catalog §4.4, open question §8.9).
      id: "prompt-only",
      label: "Prompt only",
      path: "kling-video/o3/image-reference",
      mode: "frames",
      media: {},
      prompt,
      params: { ...withSound, ...imageReferenceShot },
      settings: { quality: imageReferenceQuality },
    },
    {
      id: "video-reference",
      label: "Video reference",
      path: "kling-video/o3/video-reference",
      mode: "references",
      // Exactly one reference clip, plus up to 4 images. No sound here.
      media: { video: list("video_urls", 1), reference: referenceImages },
      requiredRoles: ["video"],
      prompt,
      params: clip,
      settings: videoReferenceSettings,
    },
    {
      id: "image-reference",
      label: "Image reference",
      path: "kling-video/o3/image-reference",
      mode: "references",
      media: { reference: referenceImages },
      prompt,
      params: { ...withSound, ...imageReferenceShot },
      settings: { quality: imageReferenceQuality },
    },
  ],
})

export const klingO3Edit = defineModel({
  ...meta,
  id: "kling-o3-edit",
  label: "Kling O3 Edit",
  aliases: ["Kling 3.0 Omni Edit"],
  description:
    "Rework an existing 3–15.5 s clip with Kling O3: a prompt and up to 4 reference images steer the change, and the result keeps the source's length.",
  bestFor:
    "Text-guided rework of footage you already have, up to 4K, without reshooting.",
  badges: ["4K"],
  category: "EDIT",
  tabs: ["edit"],
  order: 12,
  sources: [docs("video-edit")],
  settings: { quality: settings.quality },
  workflows: [
    {
      id: "video-edit",
      label: "Video edit",
      path: "kling-video/o3/video-edit",
      // One source clip (3–15.5 s, ≤200 MB) as a one-item array, plus up to 4
      // images. No duration, aspect or sound: the output follows the source.
      media: { source: list("video_urls", 1), reference: referenceImages },
      requiredRoles: ["source"],
      prompt,
      params: { quality: "mode" },
    },
  ],
})

const models = [klingO3, klingO3Edit]
export default models
