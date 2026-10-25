// Hailuo 2.3 Standard (MiniMax), docs family `hailuo-2-3`, 2 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/hailuo-2-3/standard-image-to-video
//   https://docs.higgsfield.ai/docs/models/hailuo-2-3/standard-text-to-video
// Picker: "Hailuo 2.3" in Create Video (model-catalog §4.1 row 28, §4.4),
// Standard tier only; a start frame routes to image-to-video. The output is a
// fixed 768p: neither endpoint has a resolution, aspect or end-frame field.
import { defineModel } from "../defaults"
import { single, snakeParams } from "../mappers"
import type { ModelSource, PromptRule, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/hailuo-2-3"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const settings = {
  // 6 or 10 s, sent as a JSON number (rule 5).
  duration: {
    type: "enum",
    values: ["6", "10"],
    default: "6",
    integer: true,
    labels: { "6": "6s", "10": "10s" },
  },
  promptOptimizer: { type: "boolean", default: true },
} satisfies Record<string, SettingField>

const params = snakeParams("duration", "promptOptimizer")
// Required on both; no documented length limit.
const prompt: PromptRule = { required: true }

export const hailuo23 = defineModel({
  id: "minimax-hailuo-2.3",
  label: "Hailuo 2.3",
  surface: "video",
  family: "hailuo-2-3",
  provider: "MiniMax",
  status: "live",
  description:
    "MiniMax's Standard-tier clip model at a fixed 768p. It starts from text or one image, with an optional prompt optimizer switch.",
  bestFor:
    "Low-cost 6 or 10 s clips that need believable, physics-driven motion.",
  aliases: ["MiniMax Hailuo 2.3", "Minimax Hailuo"],
  category: "GENERAL",
  tabs: ["create"],
  icon: "minimax",
  order: 73,
  sources: [docs("standard-image-to-video"), docs("standard-text-to-video")],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "minimax/hailuo-2.3/standard/image-to-video",
      // Framing follows the image.
      media: { start: single("image_url") },
      requiredRoles: ["start"],
      prompt,
      params,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "minimax/hailuo-2.3/standard/text-to-video",
      media: {},
      prompt,
      params,
    },
  ],
})

const models = [hailuo23]
export default models
