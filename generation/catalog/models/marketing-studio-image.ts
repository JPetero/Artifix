// Marketing Studio Image (Higgsfield), docs family `marketing-studio-image`,
// 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/marketing-studio-image/flare
//   https://docs.higgsfield.ai/docs/models/marketing-studio-image/sunburst
//   https://docs.higgsfield.ai/docs/models/marketing-studio-image/generate-and-edit
// One Image entry with a Version select that picks the path (decisions 4.5);
// 2.5 Flare is the default (decisions 13.12). Two modes (model-catalog §4.2):
// - Text / References: text-to-image without references, edits with 1–16;
//   `enhance_prompt` is never sent (default false), so the allOf never applies.
// - Preset: `enhance_prompt: true` (fixed), a required `preset_id` from
//   GET /marketing-studio/image/presets (proxied as "marketing-studio-presets",
//   decisions 3.14, 4.10) and 1–2 images, product first. On 2.0 Alpha the
//   quality is locked to high ("With enhance_prompt=true, quality must be
//   high"); Flare and Sunburst keep every quality.
// Both modes take the same role, so the picker shows a Mode choice.
import { defineModel } from "../defaults"
import { list, snakeParams } from "../mappers"
import type { ModelSource, SettingField, Workflow } from "../types"

export const MARKETING_PRESETS = "marketing-studio-presets"

const DOCS = "https://docs.higgsfield.ai/docs/models/marketing-studio-image"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const QUALITY_LABELS = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
}

const settings = {
  // UI-only: selects the workflow (path) and is never sent.
  version: {
    type: "enum",
    values: ["flare", "sunburst", "alpha"],
    default: "flare",
    labels: {
      flare: "2.5 Flare",
      sunburst: "2.5 Sunburst",
      alpha: "2.0 Alpha",
    },
  },
  // 2.5 Flare and Sunburst; 2.0 Alpha overrides it below.
  quality: {
    type: "enum",
    values: ["low", "medium", "high", "xhigh", "max"],
    default: "high",
    labels: QUALITY_LABELS,
  },
  resolution: {
    type: "enum",
    values: ["1k", "2k", "4k"],
    default: "2k",
    labels: { "1k": "1K", "2k": "2K", "4k": "4K" },
  },
  // Unenhanced requests are square with `auto` (usage notes).
  aspectRatio: {
    type: "enum",
    values: ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"],
    default: "auto",
    labels: { auto: "Auto" },
  },
  // Undocumented beyond its values. Only users with mature content on see
  // it (decision 13.31, lib/mature/gate.ts); everyone else sends "auto", and
  // the server refuses "low" from them.
  moderation: {
    type: "enum",
    values: ["auto", "low"],
    default: "auto",
    labels: { auto: "Standard", low: "Relaxed" },
    description:
      "Relaxed lowers the provider's moderation to its “low” level. The provider still blocks disallowed content.",
    advanced: true,
  },
  // Preset mode only; rendered once the page supplies the presets.
  presetId: {
    type: "lookup",
    label: "Preset",
    source: MARKETING_PRESETS,
    format: "uuid",
    required: true,
  },
} satisfies Record<string, SettingField>

type Version = keyof typeof settings.version.labels

// JPEG, PNG or WebP only (usage notes).
const FORMATS = ["jpg", "jpeg", "png", "webp"]
const PROMPT = { required: true, maxLength: 5000 }
const PARAMS = snakeParams("quality", "resolution", "aspectRatio", "moderation")

function version(
  id: Version,
  path: string,
  overrides?: Workflow["settings"]
): Workflow {
  return {
    id,
    label: settings.version.labels[id],
    path,
    mode: "references",
    when: { version: id },
    media: { reference: list("image_urls", 16, FORMATS) },
    prompt: PROMPT,
    params: PARAMS,
    ...(overrides ? { settings: overrides } : {}),
  }
}

/** The same version with `enhance_prompt: true` (schema allOf). */
function preset(
  id: Version,
  path: string,
  overrides?: Workflow["settings"]
): Workflow {
  return {
    id: `${id}-preset`,
    label: `${settings.version.labels[id]} preset`,
    path,
    mode: "preset",
    when: { version: id },
    // Product first, an optional person or model second (usage notes).
    media: { reference: list("image_urls", 2, FORMATS) },
    requiredRoles: ["reference"],
    prompt: PROMPT,
    params: { ...PARAMS, ...snakeParams("presetId") },
    fixed: { enhance_prompt: true },
    ...(overrides ? { settings: overrides } : {}),
  }
}

const ALPHA_QUALITY: SettingField = {
  type: "enum",
  values: ["low", "medium", "high"],
  default: "high",
  labels: QUALITY_LABELS,
}

export const marketingStudioImage = defineModel({
  id: "marketing-studio-image",
  surface: "image",
  label: "Marketing Studio Image",
  family: "marketing-studio-image",
  provider: "Higgsfield",
  status: "live",
  description:
    "Makes and edits branded product visuals, with a preset mode that stages your product from one or two photos.",
  bestFor:
    "Branded product and ad imagery, edits that draw on up to 16 references, preset-driven product-plus-model shots, and 4K final renders.",
  // Every version accepts resolution 4k.
  badges: ["4K"],
  category: "MARKETING",
  tabs: ["create", "edit"],
  order: 5,
  // No icon: the Higgsfield mark never appears in the UI (decisions 13.22).
  sources: [docs("flare"), docs("sunburst"), docs("generate-and-edit")],
  mediaModes: [
    { id: "references", label: "Text / References" },
    { id: "preset", label: "Preset" },
  ],
  settings,
  workflows: [
    version("flare", "marketing-studio/image/flare"),
    version("sunburst", "marketing-studio/image/sunburst"),
    version("alpha", "marketing-studio/image", { quality: ALPHA_QUALITY }),
    preset("flare", "marketing-studio/image/flare"),
    preset("sunburst", "marketing-studio/image/sunburst"),
    // A single value is hidden and always sent (model-catalog §4.1 rule 4).
    preset("alpha", "marketing-studio/image", {
      quality: { ...ALPHA_QUALITY, values: ["high"], default: "high" },
    }),
  ],
})

const models = [marketingStudioImage]
export default models
