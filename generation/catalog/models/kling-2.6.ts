// Kling 2.6 (Kling), docs family `kling-2-6`, 2 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-2-6/pro-text-to-video
//   https://docs.higgsfield.ai/docs/models/kling-2-6/pro-image-to-video
// Picker (model-catalog §4.1 row 15, §4.4): "Kling 2.6" in Create Video, Pro
// tier only. A start frame routes to image-to-video; there is no end frame.
// The template sent an undocumented `resolution` and a 4–10 s duration; the
// docs have `duration` 5 | 10, `sound` and `cfg_scale` instead.
import { defineModel } from "../defaults"
import { ON_OFF, single, snakeParams } from "../mappers"
import { NONE } from "../types"
import type { BodyContext, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-2-6"

const ASPECT = ["16:9", "9:16", "1:1"] as const

const settings = {
  aspectRatio: { type: "enum", values: ASPECT, default: "16:9" },
  // Integer enum, sent as a JSON number (rule 5).
  duration: {
    type: "enum",
    values: ["5", "10"],
    default: "5",
    integer: true,
    labels: { "5": "5s", "10": "10s" },
  },
  // "on" | "off" in the API, drawn as a switch (rule 6).
  sound: { type: "boolean", default: true, send: ON_OFF },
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

const params = snakeParams("duration", "sound", "cfgScale", "aspectRatio")

export const kling26 = defineModel({
  surface: "video",
  family: "kling-2-6",
  provider: "Kling",
  status: "live",
  icon: "kling",
  id: "kling-2.6",
  label: "Kling 2.6",
  description:
    "Kling's previous Pro-tier generator: 5 s or 10 s clips from a prompt or a single still, with native audio you can switch off.",
  bestFor:
    "Realistic, physics-heavy movement with sound baked in, when you want the established Kling 2.6 look.",
  badges: ["AUDIO"],
  category: "CINEMATIC",
  tabs: ["create"],
  order: 32,
  sources: [
    { kind: "docs", url: `${DOCS}/pro-text-to-video` },
    { kind: "docs", url: `${DOCS}/pro-image-to-video` },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "kling-video/v2.6/pro/image-to-video",
      media: { start: single("image_url") },
      requiredRoles: ["start"],
      prompt: { required: true },
      params,
      // No documented default on image-to-video: "Auto" omits the field
      // (rule 2) and the framing follows the image.
      settings: {
        aspectRatio: {
          type: "enum",
          values: ASPECT,
          default: NONE,
          noDefault: true,
        },
      },
      validate: checkCfgStep,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "kling-video/v2.6/pro/text-to-video",
      media: {},
      prompt: { required: true },
      params,
      validate: checkCfgStep,
    },
  ],
})

export default kling26
