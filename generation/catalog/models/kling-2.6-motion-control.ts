// Kling 2.6 Motion Control (Kling), docs family `kling-2-6-motion-control`,
// 2 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-2-6-motion-control/std
//   https://docs.higgsfield.ai/docs/models/kling-2-6-motion-control/pro
// Picker (model-catalog §4.1 row 37, §4.4; decisions 4.5): "Kling 2.6 Motion
// Control" in the Motion Control tab only, with a Standard / Pro tier select.
// The paths have no version segment (`kling-video/motion-control/*`). Fields
// and limits match Kling 3.0 Motion Control; the file stands alone because
// each model file is its own registry item.
import { defineModel } from "../defaults"
import { single, snakeParams, YES_NO } from "../mappers"
import type { MediaFieldSpec, MediaRole, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-2-6-motion-control"

const settings = {
  // UI-only: picks the path and is never sent (decisions 4.5). Standard, the
  // cheaper tier, is the default (decisions 13.12).
  tier: {
    type: "enum",
    label: "Tier",
    values: ["std", "pro"],
    default: "std",
    labels: { std: "Standard", pro: "Pro" },
  },
  // "yes" | "no" in the API, drawn as a switch (rule 6).
  keepOriginalSound: {
    type: "boolean",
    label: "Keep original sound",
    default: true,
    send: YES_NO,
  },
  characterOrientation: {
    type: "enum",
    label: "Character orientation",
    values: ["image", "video"],
    default: "video",
    labels: { image: "Match image", video: "Match video" },
  },
} satisfies Record<string, SettingField>

// Both slots are required by the schema. Usage notes (checked before upload,
// not expressible here yet): the character image is at most 10 MB with sides
// of 300–65,536 px; the motion clip runs 3–30 s and is compressed above
// 100 MB. The output length follows the clip, so `duration` is never sent.
const media: Partial<Record<MediaRole, MediaFieldSpec>> = {
  start: single("image_url"),
  source: single("video_url"),
}
const params = snakeParams("keepOriginalSound", "characterOrientation")

export const kling26MotionControl = defineModel({
  surface: "video",
  family: "kling-2-6-motion-control",
  provider: "Kling",
  status: "live",
  icon: "kling",
  id: "kling-2.6-motion-control",
  label: "Kling 2.6 Motion Control",
  description:
    "Previous-generation Kling motion transfer: drives a character image with the moves of a 3–30 s reference video, in Standard or Pro quality.",
  bestFor:
    "Lower-cost motion recasting when Kling 3.0 Motion Control quality isn't needed.",
  category: "MOTION",
  tabs: ["motion"],
  order: 35,
  sources: [
    { kind: "docs", url: `${DOCS}/std` },
    { kind: "docs", url: `${DOCS}/pro` },
  ],
  settings,
  workflows: [
    {
      id: "std",
      label: "Standard",
      path: "kling-video/motion-control/std",
      when: { tier: "std" },
      media,
      requiredRoles: ["start", "source"],
      // Optional (schema default ""); a blank prompt is omitted.
      prompt: { required: false },
      params,
    },
    {
      id: "pro",
      label: "Pro",
      path: "kling-video/motion-control/pro",
      when: { tier: "pro" },
      media,
      requiredRoles: ["start", "source"],
      prompt: { required: false },
      params,
    },
  ],
})

export default kling26MotionControl
