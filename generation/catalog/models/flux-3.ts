// Template-only (decisions 4.3, 13.11; model-catalog §6.1): the Studio
// template's "Flux 3" submits to blackforestlabs/flux-3/{text,image}-to-video
// (its `t2v` helper derives the image path by string replacement), which no
// docs page or console record documents. This file keeps those paths and the
// template's generic video settings as evidence. It stays out of the picker
// and off the server (UNVERIFIED_MODEL_IDS, status "template-only") until
// POST /estimate and a schema source confirm it.
// Source: https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/flux-3.ts
import { defineModel } from "../defaults"
import { single, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const TEMPLATE: ModelSource = {
  kind: "template",
  url: "https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/flux-3.ts",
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

// The template sends all three to both paths (model-catalog §5.3).
const params = snakeParams("aspectRatio", "resolution", "duration")

export const flux3 = defineModel({
  id: "flux-3",
  label: "Flux 3",
  surface: "video",
  family: "flux-3",
  provider: "Black Forest Labs",
  status: "template-only",
  description:
    "Black Forest Labs' video model as the Studio template wires it, from text or a start frame. Its paths are not documented yet, so it stays hidden until we confirm them.",
  bestFor: "Short clips from a prompt or one image, once confirmed.",
  category: "GENERAL",
  tabs: ["create"],
  icon: "flux",
  order: 54,
  sources: [TEMPLATE],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: "blackforestlabs/flux-3/image-to-video",
      media: { start: single("image_url") },
      requiredRoles: ["start"],
      prompt: { required: false },
      params,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: "blackforestlabs/flux-3/text-to-video",
      media: {},
      prompt: { required: true },
      params,
    },
  ],
})

const models = [flux3]
export default models
