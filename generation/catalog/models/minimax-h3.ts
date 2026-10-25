// MiniMax H3 (MiniMax), docs family `minimax-h3`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/minimax-h3/image-to-video
//   https://docs.higgsfield.ai/docs/models/minimax-h3/reference-to-video
//   https://docs.higgsfield.ai/docs/models/minimax-h3/text-to-video
// Picker: "MiniMax H3" in Create Video (model-catalog §4.1 row 27, §4.4) with
// Text / Frames and References modes. The template always sent
// `resolution: "720p"`, which every endpoint rejects.
import { defineModel } from "../defaults"
import { frames, list, snakeParams } from "../mappers"
import type { ModelSource, PromptRule, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/minimax-h3"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const settings = {
  // For text-only requests both auto and adaptive mean 16:9.
  aspectRatio: {
    type: "enum",
    values: ["auto", "adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    default: "auto",
    labels: { auto: "Auto", adaptive: "Adaptive" },
  },
  duration: { type: "range", min: 5, max: 15, default: 5, unit: "s" },
  // One case-sensitive value: hidden and always sent (rule 4).
  resolution: { type: "enum", values: ["2K"], default: "2K" },
  // The docs give only the title.
  aigcWatermark: {
    type: "boolean",
    label: "AIGC watermark",
    default: false,
    advanced: true,
  },
} satisfies Record<string, SettingField>

const common = snakeParams("duration", "resolution", "aigcWatermark")
const aspect = snakeParams("aspectRatio")
// Non-blank. The provider uses only the first 7,000 characters, so the
// counter and the hard stop sit there (rule 7); the schema has no maximum.
const prompt: PromptRule = { required: true, maxLength: 7000 }

export const minimaxH3 = defineModel({
  id: "minimax-h3",
  label: "MiniMax H3",
  surface: "video",
  family: "minimax-h3",
  provider: "MiniMax",
  status: "live",
  description:
    "MiniMax's newest generator with output locked at 2K, steerable by a prompt alone, first and last frames, or mixed image, clip and sound references.",
  bestFor:
    "Sharp 5–15 s clips and reference-driven scenes that combine stills, footage and sound cues.",
  category: "GENERAL",
  tabs: ["create"],
  icon: "minimax",
  order: 72,
  sources: [
    docs("image-to-video"),
    docs("reference-to-video"),
    docs("text-to-video"),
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
      path: "minimax/h3/image-to-video",
      mode: "frames",
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      prompt,
      // No aspect ratio: the output follows the keyframe even when one is sent.
      params: common,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "minimax/h3/text-to-video",
      mode: "frames",
      media: {},
      prompt,
      params: { ...common, ...aspect },
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: "minimax/h3/reference-to-video",
      mode: "references",
      // Reference videos and audio are normalized to a 15 s budget (whether it
      // is shared is undocumented). Empty arrays are never sent.
      media: {
        reference: list("image_urls", 9),
        video: list("video_urls", 3),
        audio: list("audio_urls", 3),
      },
      // Schema: image_urls, else video_urls, is required; audio can't be alone.
      requireAnyOf: ["reference", "video"],
      prompt,
      params: { ...common, ...aspect },
    },
  ],
})

const models = [minimaxH3]
export default models
