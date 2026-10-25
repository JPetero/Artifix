// Z-Image Turbo (Alibaba), docs family `z-image-turbo`, 1 workflow, Live:
//   https://docs.higgsfield.ai/docs/models/z-image-turbo/generate
// Text only (`additionalProperties: false`). Prompt 1–800 characters.
// `prompt_extend` is billed at the enhanced price tier (usage notes).
import { defineModel } from "../defaults"
import { snakeParams } from "../mappers"

export const zImageTurbo = defineModel({
  id: "z-image-turbo",
  surface: "image",
  label: "Z-Image Turbo",
  family: "z-image-turbo",
  provider: "Alibaba",
  status: "live",
  description:
    "Speed-first text-to-image for rapid, low-cost drafts, with an optional prompt rewrite.",
  bestFor:
    "Rapid iteration, throwaway drafts and quick lifelike portraits from short prompts, with optional prompt rewriting for more polish.",
  badges: ["FAST"],
  category: "FAST",
  tabs: ["create"],
  icon: "z-image",
  order: 12,
  // The live label (decisions 4.7).
  aliases: ["Z-Image"],
  sources: [
    {
      kind: "docs",
      url: "https://docs.higgsfield.ai/docs/models/z-image-turbo/generate",
    },
  ],
  settings: {
    aspectRatio: {
      type: "enum",
      values: [
        "1:1",
        "2:3",
        "3:2",
        "3:4",
        "4:3",
        "7:9",
        "9:7",
        "9:16",
        "16:9",
        "21:9",
      ],
      default: "1:1",
    },
    resolution: {
      type: "enum",
      values: ["1k", "2k"],
      default: "1k",
      labels: { "1k": "1K", "2k": "2K" },
    },
    promptExtend: {
      type: "boolean",
      label: "Prompt extend",
      default: false,
      description:
        "Rewrites and reasons over the prompt first. Billed at the enhanced price tier.",
    },
    seed: {
      type: "seed",
      min: 0,
      max: 2_147_483_647,
      advanced: true,
      description: "Leave empty for a random seed.",
    },
  },
  workflows: [
    {
      id: "text-to-image",
      label: "Text to image",
      path: "z-image/turbo",
      media: {},
      prompt: { required: true, maxLength: 800 },
      params: snakeParams("seed", "resolution", "aspectRatio", "promptExtend"),
    },
  ],
})

const models = [zImageTurbo]
export default models
