// Kling 3.0 (Kling), docs family `kling-3`, 8 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-3/standard-text-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/standard-image-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/pro-text-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/pro-image-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/4k-text-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/4k-image-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/turbo-text-to-video
//   https://docs.higgsfield.ai/docs/models/kling-3/turbo-image-to-video
// Picker (model-catalog §4.1 rows 13–14, §4.4; decisions 4.5): "Kling 3.0"
// with a Standard / Pro / 4K tier select that picks the std / pro / 4k path
// segment, and "Kling 3.0 Turbo", a separate entry because its fields differ
// (resolution; no sound, multi-shot, elements or end frame). Both sit in
// Create Video, and a start frame routes to image-to-video.
//
// Not offered (v1):
// - `elements`: element ids must belong to the account that owns our key and
//   no documented endpoint lists them (decisions 4.10).
//
// Multi-shot: `multi_shots` is a switch, and while it is on the shot editor
// fills `multi_prompt` (1–6 shots, each a prompt of at most 512 characters
// and 1–15 s; a `shots` setting, generation/catalog/structured.ts). Custom
// shots are optional ("with multi_shots enabled and no custom shots, the
// top-level duration is retained"); an empty list is never sent as [], since
// Standard has minItems 1. The shot durations are summed for generation and
// billing (usage notes).
import { defineModel } from "../defaults"
import { frames, ON_OFF, single, snakeParams } from "../mappers"
import type {
  BodyContext,
  ModelSource,
  PromptRule,
  SettingField,
  Workflow,
} from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-3"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const ASPECT = ["16:9", "9:16", "1:1"] as const

type Tier = "std" | "pro" | "4k"
const TIER_LABEL: Record<Tier, string> = {
  std: "Standard",
  pro: "Pro",
  "4k": "4K",
}

const settings = {
  // UI-only: picks the path segment and is never sent (decisions 4.5). The
  // cheapest tier is the default, as for Seedance's 720p (decisions 13.12).
  tier: {
    type: "enum",
    label: "Tier",
    values: ["std", "pro", "4k"],
    default: "std",
    labels: TIER_LABEL,
  },
  // Declared on text-to-video only, so it disappears with a start frame.
  aspectRatio: { type: "enum", values: ASPECT, default: "16:9" },
  duration: { type: "range", min: 3, max: 15, default: 5, unit: "s" },
  // `sound` is "on" | "off" in the API, drawn as a switch (rule 6).
  sound: { type: "boolean", default: true, send: ON_OFF },
  multiShots: { type: "boolean", label: "Multi-shot", default: false },
  // Custom shots, only while Multi-shot is on (usage notes).
  multiPrompt: {
    type: "shots",
    label: "Shots",
    minShots: 1,
    maxShots: 6,
    promptMaxLength: 512,
    minDuration: 1,
    maxDuration: 15,
    dependsOn: { key: "multiShots", value: true },
  },
  cfgScale: {
    type: "range",
    label: "CFG scale",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.5,
    advanced: true,
  },
} satisfies Record<string, SettingField>

/** `cfg_scale` is a multiple of 0.01 (schema `multipleOf`); range parsing does not check steps. */
function checkCfgStep({ settings }: BodyContext): void {
  const value = settings.cfgScale
  if (
    typeof value === "number" &&
    Math.abs(value * 100 - Math.round(value * 100)) > 1e-6
  )
    throw new Error("CFG scale: use steps of 0.01.")
}

// Usage notes, not the schema: always a non-empty prompt, at most 2,500
// characters (the API truncates beyond).
const PROMPT: PromptRule = { required: true, maxLength: 2500 }
const common = snakeParams(
  "duration",
  "sound",
  "multiShots",
  "multiPrompt",
  "cfgScale"
)

function imageToVideo(tier: Tier): Workflow {
  return {
    id: `${tier}-image-to-video`,
    label: `${TIER_LABEL[tier]} · Image to video`,
    path: `kling-video/v3.0/${tier}/image-to-video`,
    when: { tier },
    // image_url is the first frame; last_image_url optionally the last.
    media: frames("image_url", "last_image_url"),
    requiredRoles: ["start"],
    prompt: PROMPT,
    params: common,
    validate: checkCfgStep,
  }
}

function textToVideo(tier: Tier): Workflow {
  return {
    id: `${tier}-text-to-video`,
    label: `${TIER_LABEL[tier]} · Text to video`,
    path: `kling-video/v3.0/${tier}/text-to-video`,
    when: { tier },
    media: {},
    prompt: PROMPT,
    params: { ...common, ...snakeParams("aspectRatio") },
    validate: checkCfgStep,
  }
}

const meta = {
  surface: "video",
  family: "kling-3",
  provider: "Kling",
  status: "live",
  icon: "kling",
  tabs: ["create"],
} as const

export const kling3 = defineModel({
  ...meta,
  id: "kling-3",
  label: "Kling 3.0",
  description:
    "Kling's 3.0 generator in Standard, Pro and 4K tiers: 3–15 s clips from a prompt or a start/end frame pair, with native sound and an optional multi-shot mode.",
  bestFor:
    "Clips with synced audio, first-to-last-frame transitions and true 4K delivery, at the tier your budget allows.",
  badges: ["TOP", "AUDIO", "4K"],
  category: "GENERAL",
  order: 30,
  aliases: ["Kling 3.0 Standard", "Kling 3.0 Pro", "Kling 3.0 4K"],
  sources: [
    docs("standard-text-to-video"),
    docs("standard-image-to-video"),
    docs("pro-text-to-video"),
    docs("pro-image-to-video"),
    docs("4k-text-to-video"),
    docs("4k-image-to-video"),
  ],
  settings,
  // Image-to-video first: the more specific workflow wins (routing rule).
  workflows: [
    imageToVideo("std"),
    textToVideo("std"),
    imageToVideo("pro"),
    textToVideo("pro"),
    imageToVideo("4k"),
    textToVideo("4k"),
  ],
})

export const kling3Turbo = defineModel({
  ...meta,
  id: "kling-3-turbo",
  label: "Kling 3.0 Turbo",
  description:
    "The quick Kling 3.0 variant: 3–15 s clips at 720p or 1080p from a prompt or a single start frame, without sound, multi-shot or an end frame.",
  bestFor:
    "Fast, simple drafts and image animation when you don't need audio or a closing frame.",
  badges: ["FAST"],
  category: "FAST",
  order: 31,
  sources: [docs("turbo-text-to-video"), docs("turbo-image-to-video")],
  settings: {
    aspectRatio: settings.aspectRatio,
    duration: settings.duration,
    // 720p is the API default and the cheaper option (decisions 13.12).
    resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  },
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "kling-video/v3.0-turbo/image-to-video",
      media: { start: single("image_url") },
      requiredRoles: ["start"],
      // Usage notes: at most 2,500 characters here (truncated beyond).
      prompt: { required: true, maxLength: 2500 },
      params: snakeParams("duration", "resolution"),
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "kling-video/v3.0-turbo/text-to-video",
      media: {},
      // Usage notes: 3,072 characters on text-to-video.
      prompt: { required: true, maxLength: 3072 },
      params: snakeParams("duration", "resolution", "aspectRatio"),
    },
  ],
})

const models = [kling3, kling3Turbo]
export default models
