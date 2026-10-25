// Qwen Image 3 (Alibaba), docs family `qwen-image-3`, 2 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/qwen-image-3/edit
//   https://docs.higgsfield.ai/docs/models/qwen-image-3/text-to-image
// One Image entry (decisions 4.5): 1–3 references route to /edit, none to
// /text-to-image. Both schemas have `additionalProperties: false` and an allOf:
// when `enable_thinking` is true, `prompt_extend` must be true. The `if` only
// fires when the field is present, so both switches are always sent, and
// turning Prompt extend off also turns Thinking off (model-catalog §4.2), so
// the invalid pair is never sent.
import { defineModel } from "../defaults"
import { list, snakeParams } from "../mappers"
import type { BodyContext, ModelSource, PromptRule } from "../types"

const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `https://docs.higgsfield.ai/docs/models/qwen-image-3/${page}`,
})

// Non-whitespace required (trimmed); the 4,500-token guidance is advisory.
const prompt: PromptRule = { required: true }

const params = snakeParams(
  "seed",
  "resolution",
  "aspectRatio",
  "promptExtend",
  "enableThinking",
  "negativePrompt",
  "promptExtendMode"
)

/** Prompt extend off sends Thinking off too (model-catalog §4.2). */
function thinkingFollowsExtend({ body, settings }: BodyContext) {
  return settings.promptExtend === false
    ? { ...body, enable_thinking: false }
    : body
}

export const qwenImage3 = defineModel({
  id: "qwen-image-3",
  surface: "image",
  label: "Qwen Image 3",
  family: "qwen-image-3",
  provider: "Alibaba",
  status: "live",
  description:
    "Alibaba's bilingual image model with reasoning-assisted prompting and edits from up to three images.",
  bestFor:
    "Chinese or English prompts, instruction-style edits on 1–3 ordered references, negative prompts, and reproducible seeds.",
  category: "GENERAL",
  tabs: ["create", "edit"],
  icon: "qwen",
  order: 9,
  sources: [docs("edit"), docs("text-to-image")],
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
    // Tiers; 2k square is 1536×1536 (usage notes).
    resolution: {
      type: "enum",
      values: ["1k", "2k"],
      default: "1k",
      labels: { "1k": "1K", "2k": "2K" },
    },
    promptExtend: {
      type: "boolean",
      label: "Prompt extend",
      default: true,
      description: "Improves the prompt before generating.",
    },
    enableThinking: {
      type: "boolean",
      label: "Thinking",
      default: true,
      description:
        "Reasons over the prompt for better images. Off whenever Prompt extend is off.",
    },
    // direct | agent on text-to-image; the edit workflow narrows it below.
    promptExtendMode: {
      type: "enum",
      label: "Prompt extend mode",
      values: ["direct", "agent"],
      default: "direct",
      labels: { direct: "Direct", agent: "Agent" },
      advanced: true,
    },
    negativePrompt: {
      type: "text",
      label: "Negative prompt",
      placeholder: "Content, styles or artifacts to avoid",
      advanced: true,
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
      id: "edit",
      label: "Edit",
      path: "alibaba/qwen-image-3/edit",
      media: { reference: list("image_urls", 3) },
      requiredRoles: ["reference"],
      prompt,
      params,
      // Agent enhancement is text-to-image only: a single value, hidden and
      // always sent (model-catalog §4.1 rule 4).
      settings: {
        promptExtendMode: {
          type: "enum",
          label: "Prompt extend mode",
          values: ["direct"],
          default: "direct",
        },
      },
      body: thinkingFollowsExtend,
    },
    {
      id: "text-to-image",
      label: "Text to image",
      path: "alibaba/qwen-image-3/text-to-image",
      media: {},
      prompt,
      params,
      body: thinkingFollowsExtend,
    },
  ],
})

const models = [qwenImage3]
export default models
