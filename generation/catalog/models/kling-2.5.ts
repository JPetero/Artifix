// Kling 2.5 Turbo (Kling), docs family `kling-2-5-turbo`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-2-5-turbo/pro-text-to-video
//   https://docs.higgsfield.ai/docs/models/kling-2-5-turbo/pro-image-to-video
//   https://docs.higgsfield.ai/docs/models/kling-2-5-turbo/standard-image-to-video
// Picker (model-catalog §4.1 row 16, §4.4; decisions 4.5): "Kling 2.5 Turbo"
// in Create Video with a Standard / Pro tier select. Pro takes text or a start
// frame; Standard exists only as image-to-video (its path spells `standard`,
// where Kling 3.0 uses `std`), so Standard without a start frame asks for one.
// The id stays the template's `kling-2.5`, which only reached Standard
// image-to-video and sent an undocumented `aspect_ratio` and `resolution`.
// None of these endpoints has `sound` or `aspect_ratio`.
import { defineModel } from "../defaults"
import { single, snakeParams } from "../mappers"
import type { BodyContext, SettingField, Workflow } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-2-5-turbo"

const settings = {
  // UI-only: picks the path and is never sent (decisions 4.5). Pro is the
  // default because it is the only tier with text-to-video.
  tier: {
    type: "enum",
    label: "Tier",
    description: "Standard works from a start frame only.",
    values: ["standard", "pro"],
    default: "pro",
    labels: { standard: "Standard", pro: "Pro" },
  },
  // Integer enum, sent as a JSON number (rule 5).
  duration: {
    type: "enum",
    values: ["5", "10"],
    default: "5",
    integer: true,
    labels: { "5": "5s", "10": "10s" },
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
  // Schema default "": omitted while blank.
  negativePrompt: {
    type: "text",
    label: "Negative prompt",
    default: "",
    placeholder: "What to keep out of the video",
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

const params = snakeParams("duration", "cfgScale", "negativePrompt")

function imageToVideo(tier: "standard" | "pro", label: string): Workflow {
  return {
    id: `${tier}-image-to-video`,
    label: `${label} · Image to video`,
    path: `kling-video/v2.5-turbo/${tier}/image-to-video`,
    when: { tier },
    media: { start: single("image_url") },
    requiredRoles: ["start"],
    prompt: { required: true },
    params,
    validate: checkCfgStep,
  }
}

export const kling25Turbo = defineModel({
  surface: "video",
  family: "kling-2-5-turbo",
  provider: "Kling",
  status: "live",
  icon: "kling",
  id: "kling-2.5",
  label: "Kling 2.5 Turbo",
  description:
    "Low-cost Kling Turbo release: 5 s or 10 s clips from text (Pro) or a start image (Standard or Pro), with negative prompt and CFG control but no sound.",
  bestFor:
    "Budget drafts and simple image animation when audio and aspect control don't matter.",
  badges: ["FAST"],
  category: "FAST",
  tabs: ["create"],
  order: 33,
  aliases: ["Kling 2.5"],
  sources: [
    { kind: "docs", url: `${DOCS}/pro-text-to-video` },
    { kind: "docs", url: `${DOCS}/pro-image-to-video` },
    { kind: "docs", url: `${DOCS}/standard-image-to-video` },
  ],
  settings,
  workflows: [
    imageToVideo("standard", "Standard"),
    imageToVideo("pro", "Pro"),
    {
      id: "pro-text-to-video",
      label: "Pro · Text to video",
      path: "kling-video/v2.5-turbo/pro/text-to-video",
      when: { tier: "pro" },
      media: {},
      prompt: { required: true },
      params,
      validate: checkCfgStep,
    },
  ],
})

export default kling25Turbo
