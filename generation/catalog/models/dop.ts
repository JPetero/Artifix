// Template-only (decisions 4.3, 13.11; model-catalog §6.1): the Studio
// template's "DoP" submits a start frame to higgsfield-ai/dop/lite, which no
// docs page or console record documents. This file keeps the template's path
// and generic video settings as evidence. It stays out of the picker and off
// the server (UNVERIFIED_MODEL_IDS, status "template-only") until
// POST /estimate and a schema source confirm it. No icon: the Higgsfield mark
// never appears in the UI (brief §1d).
// Source: https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/dop.ts
import { defineModel } from "../defaults"
import { single, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const TEMPLATE: ModelSource = {
  kind: "template",
  url: "https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/dop.ts",
}

const settings = {
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1"],
    default: "16:9",
  },
  resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  duration: { type: "range", min: 4, max: 10, default: 5, unit: "s" },
} satisfies Record<string, SettingField>

export const dop = defineModel({
  id: "dop",
  label: "DoP",
  surface: "video",
  family: "dop",
  provider: "Higgsfield",
  status: "template-only",
  description:
    "A camera-motion model that animates one start frame, as the Studio template wires it. Its path is not documented yet, so it stays hidden until we confirm it.",
  bestFor: "Animating a still with camera movement, once confirmed.",
  category: "MOTION",
  tabs: ["create"],
  order: 67,
  sources: [TEMPLATE],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "higgsfield-ai/dop/lite",
      media: { start: single("image_url") },
      requiredRoles: ["start"],
      prompt: { required: false },
      // The template sends all three whatever the endpoint declares (§5.3).
      params: snakeParams("aspectRatio", "resolution", "duration"),
    },
  ],
})

const models = [dop]
export default models
