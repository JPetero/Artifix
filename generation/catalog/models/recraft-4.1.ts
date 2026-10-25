// Recraft V4.1 (Recraft), 4 workflows behind 2 Image entries, Live
// (decisions 4.5, model-catalog §4.2):
//   Recraft V4.1, docs families `recraft-v4-1` (1K) and `recraft-v4-1-pro` (2K):
//     https://docs.higgsfield.ai/docs/models/recraft-v4-1/text-to-image
//     https://docs.higgsfield.ai/docs/models/recraft-v4-1-pro/generate
//   Recraft V4.1 Utility, docs families `recraft-v4-1-utility` (1K) and
//   `recraft-v4-1-utility-pro` (2K):
//     https://docs.higgsfield.ai/docs/models/recraft-v4-1-utility/text-to-image
//     https://docs.higgsfield.ai/docs/models/recraft-v4-1-utility-pro/text-to-image
// Each endpoint's `resolution` enum has one value, so the Resolution select
// picks the path and the endpoint's value is sent fixed. Text only
// (`additionalProperties: false`, no image input).
//
// Colours: `colors` ([{ rgb: [R, G, B] }]) is a palette setting and
// `background_color` ({ rgb: [R, G, B] }) a colour setting; the UI holds hex
// strings and the mapper sends the documented objects (structured.ts). The
// schema sets no palette size; the picker stops at 5 colours (our cap).
import { defineModel } from "../defaults"
import { snakeParams } from "../mappers"
import type { ModelSource, SettingField, Workflow } from "../types"

const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `https://docs.higgsfield.ai/docs/models/${page}`,
})

const settings = {
  // UI-only: selects the standard (1K) or Pro (2K) path and is never sent as
  // a setting; the endpoint's single documented value goes in `fixed`.
  resolution: {
    type: "enum",
    values: ["1k", "2k"],
    default: "1k",
    labels: { "1k": "1K", "2k": "2K" },
  },
  aspectRatio: {
    type: "enum",
    values: [
      "1:1",
      "2:1",
      "1:2",
      "3:2",
      "2:3",
      "4:3",
      "3:4",
      "5:4",
      "4:5",
      "6:10",
      "14:10",
      "10:14",
      "16:9",
      "9:16",
    ],
    default: "1:1",
  },
  outputFormat: {
    type: "enum",
    values: ["jpg", "png", "webp"],
    default: "jpg",
    labels: { jpg: "JPG", png: "PNG", webp: "WebP" },
  },
  colors: {
    type: "palette",
    label: "Colour palette",
    description: "Colours the image should lean on.",
    maxColors: 5,
  },
  backgroundColor: {
    type: "color",
    label: "Background colour",
  },
} satisfies Record<string, SettingField>

type Tier = "standard" | "pro"
type Resolution = "1k" | "2k"

function tier(
  id: Tier,
  label: string,
  path: string,
  resolution: Resolution
): Workflow {
  return {
    id,
    label,
    path,
    when: { resolution },
    media: {},
    prompt: { required: true, maxLength: 10000 },
    params: snakeParams(
      "aspectRatio",
      "outputFormat",
      "colors",
      "backgroundColor"
    ),
    fixed: { resolution },
  }
}

const meta = {
  surface: "image",
  provider: "Recraft",
  status: "live",
  category: "DESIGN",
  tabs: ["create"],
  icon: "recraft",
} as const

export const recraft41 = defineModel({
  ...meta,
  id: "recraft-4.1",
  label: "Recraft V4.1",
  family: "recraft-v4-1",
  description:
    "Recraft V4.1 for clean graphic design and illustration, at 1K or 2K, as JPG, PNG or WebP.",
  bestFor:
    "Logos, icons, flat illustrations and brand graphics, across 14 aspect ratios.",
  order: 10,
  aliases: ["Recraft 4.1"],
  sources: [
    docs("recraft-v4-1/text-to-image"),
    docs("recraft-v4-1-pro/generate"),
  ],
  settings,
  workflows: [
    tier("standard", "1K", "recraft/v4.1/text-to-image", "1k"),
    tier("pro", "2K (Pro)", "recraft/v4.1/pro/text-to-image", "2k"),
  ],
})

export const recraft41Utility = defineModel({
  ...meta,
  id: "recraft-4.1-utility",
  label: "Recraft V4.1 Utility",
  family: "recraft-v4-1-utility",
  // The docs never say what "Utility" changes; this paraphrases the live
  // picker's hint (model-catalog §4.2).
  description:
    "Recraft V4.1's utility variant, aimed at plain, evenly lit scenes, at 1K or 2K.",
  bestFor:
    "Uncluttered compositions with soft, even lighting, such as simple product setups or clean backdrops.",
  order: 11,
  sources: [
    docs("recraft-v4-1-utility/text-to-image"),
    docs("recraft-v4-1-utility-pro/text-to-image"),
  ],
  settings,
  workflows: [
    tier("standard", "1K", "recraft/v4.1/utility/text-to-image", "1k"),
    tier("pro", "2K (Pro)", "recraft/v4.1/utility/pro/text-to-image", "2k"),
  ],
})

const models = [recraft41, recraft41Utility]
export default models
