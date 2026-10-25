// Template-only (decisions 4.3, 13.11; model-catalog §6.1): the Studio
// template's "Flux 2" submits to `flux-2-pro`, which no docs page or console
// record documents. This file keeps the template's path and its generic
// image settings (aspect ratio, 1k/2k/4k, up to 8 references as
// `image_urls`) as evidence. It stays out of the picker and off the server
// (UNVERIFIED_MODEL_IDS, status "template-only") until POST /estimate and a
// schema source confirm it.
// Source: https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/flux-2.ts
import { defineModel } from "../defaults"
import { list, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const TEMPLATE: ModelSource = {
  kind: "template",
  url: "https://github.com/higgsfield-ai/app-templates/blob/2b6343a/generation/catalog/models/flux-2.ts",
}

const settings = {
  aspectRatio: {
    type: "enum",
    values: ["auto", "1:1", "4:3", "3:4", "16:9", "9:16"],
    default: "1:1",
  },
  resolution: { type: "enum", values: ["1k", "2k", "4k"], default: "1k" },
} satisfies Record<string, SettingField>

export const flux2 = defineModel({
  id: "flux-2",
  label: "Flux 2",
  surface: "image",
  family: "flux-2",
  provider: "Black Forest Labs",
  status: "template-only",
  description:
    "Black Forest Labs' image model as the Studio template wires it. Its path is not documented yet, so it stays hidden until we confirm it.",
  bestFor: "Prompted images with optional references, once confirmed.",
  category: "GENERAL",
  tabs: ["create"],
  icon: "flux",
  order: 40,
  sources: [TEMPLATE],
  settings,
  workflows: [
    {
      id: "text-to-image",
      label: "Text to image",
      path: "flux-2-pro",
      media: { reference: list("image_urls", 8) },
      prompt: { required: true },
      params: snakeParams("aspectRatio", "resolution"),
    },
  ],
})

const models = [flux2]
export default models
