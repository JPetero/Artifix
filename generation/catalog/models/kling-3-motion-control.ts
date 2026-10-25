// Kling 3.0 Motion Control (Kling), docs family `kling-3-motion-control`,
// 2 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/kling-3-motion-control/std
//   https://docs.higgsfield.ai/docs/models/kling-3-motion-control/pro
// Picker (model-catalog §4.1 row 36, §4.4; decisions 4.5): "Kling 3.0 Motion
// Control" in the Motion Control tab only, with a Standard / Pro tier select
// that picks the path. The template's two entries (`kling-3-motion-std`,
// `kling-3-motion-pro`) are folded into this one, and its `video` role is
// our `source` (the motion clip).
import { defineModel } from "../defaults"
import { single, snakeParams, YES_NO } from "../mappers"
import type { MediaFieldSpec, MediaRole, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/kling-3-motion-control"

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

export const kling3MotionControl = defineModel({
  surface: "video",
  family: "kling-3-motion-control",
  provider: "Kling",
  status: "live",
  icon: "kling",
  id: "kling-3-motion-control",
  label: "Kling 3.0 Motion Control",
  description:
    "Puts the character from one still image into the movement of a 3–30 s reference clip, in Standard or Pro quality; the result is as long as the clip.",
  bestFor:
    "Recasting dances, gestures and performances onto your own character, optionally keeping the clip's original audio.",
  category: "MOTION",
  tabs: ["motion"],
  order: 34,
  aliases: ["Kling 3.0 Motion Control Pro"],
  sources: [
    { kind: "docs", url: `${DOCS}/std` },
    { kind: "docs", url: `${DOCS}/pro` },
  ],
  settings,
  workflows: [
    {
      id: "std",
      label: "Standard",
      path: "kling-video/v3/motion-control/std",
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
      path: "kling-video/v3/motion-control/pro",
      when: { tier: "pro" },
      media,
      requiredRoles: ["start", "source"],
      prompt: { required: false },
      params,
    },
  ],
})

export default kling3MotionControl
