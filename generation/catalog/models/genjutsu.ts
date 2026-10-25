// Genjutsu (Higgsfield), docs family `genjutsu`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/genjutsu/motion-transfer
//   https://docs.higgsfield.ai/docs/models/genjutsu/object-swap
//   https://docs.higgsfield.ai/docs/models/genjutsu/restyle
// Picker: one "Genjutsu" entry in two tabs (model-catalog §4.1 row 35, §4.4):
// Motion transfer under Motion Control, Object swap (and Restyle, below) under
// Edit Video. Always the `higgsfield/genjutsu/…` paths, never the hidden,
// misspelled legacy `higgsfiled/genjutsu/…` ones.
//
// The API checks the source clip and we cannot (a MediaItem carries no
// duration, size or dimensions): at least 4 s on all three, anything past
// 30 s is trimmed, object swap needs at least 409,600 pixels per frame, and a
// restyle source is at most 200 MiB. The output length follows the trimmed
// source, so there is no duration setting.
//
// Restyle's required `preset_id` comes from the documented presets list
// (GET /models/higgsfield/genjutsu/restyle/v1.0/presets, decision 3.14),
// which /api/lookups/genjutsu-restyle-presets proxies with the server key and
// the settings dialog offers as "Style preset". The installed entry is
// `genjutsuWithRestyle` (three modes); `genjutsu` is the same entry without
// Restyle, kept for tests.
import { defineModel } from "../defaults"
import { list, single } from "../mappers"
import type {
  BodyContext,
  ModelSource,
  PromptRule,
  SettingField,
  Workflow,
} from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/genjutsu"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

/** Lookup list id of the documented restyle presets (`id`, `name`, `preview_url`). */
export const RESTYLE_PRESETS = "genjutsu-restyle-presets"

const settings = {
  // The same set on all three workflows; the docs list it in different orders.
  resolution: {
    type: "enum",
    values: ["480p", "720p", "1080p"],
    default: "720p",
  },
  // Required on restyle; rendered only once the page supplies the presets.
  presetId: {
    type: "lookup",
    label: "Style preset",
    source: RESTYLE_PRESETS,
    format: "uuid",
    required: true,
  },
} satisfies Record<string, SettingField>

// Optional on all three (default ""), so a blank prompt is omitted.
const prompt: PromptRule = { required: false, maxLength: 10_000 }

/**
 * Motion transfer and object swap take the same inputs, so only the chosen
 * mode tells them apart: a plane without one is refused instead of being sent
 * to whichever workflow comes first.
 */
function requireMode({ entry, plane }: BodyContext): void {
  if (plane.inputMode) return
  const modes = (entry.mediaModes ?? []).map((mode) => mode.label)
  throw new Error(`Choose a ${entry.label} mode: ${modes.join(", ")}.`)
}

const motionTransfer: Workflow = {
  id: "motion-transfer",
  label: "Motion transfer",
  path: "higgsfield/genjutsu/motion-transfer/v1.0",
  mode: "motion-transfer",
  // The source clip drives the motion; 1–8 images give the new characters.
  media: { source: single("video_url"), reference: list("image_urls", 8) },
  requiredRoles: ["source", "reference"],
  prompt,
  params: { resolution: "resolution" },
  validate: requireMode,
}

const objectSwap: Workflow = {
  id: "object-swap",
  label: "Object swap",
  path: "higgsfield/genjutsu/object-swap/v1.0",
  mode: "object-swap",
  // 1–8 images of what goes into the clip.
  media: { source: single("video_url"), reference: list("image_urls", 8) },
  requiredRoles: ["source", "reference"],
  prompt,
  params: { resolution: "resolution" },
  validate: requireMode,
}

const restyle: Workflow = {
  id: "restyle",
  label: "Restyle",
  path: "higgsfield/genjutsu/restyle/v1.0",
  mode: "restyle",
  // Up to 5 optional character images. `image_urls` is never null: with no
  // images it is omitted (the schema default is []).
  media: { source: single("video_url"), reference: list("image_urls", 5) },
  requiredRoles: ["source"],
  // The prompt adds guidance to the preset. Resolution picks the price tier;
  // framing follows the source, and the source audio is kept.
  prompt,
  params: { presetId: "preset_id", resolution: "resolution" },
  validate: requireMode,
}

const MOTION_MODE = {
  id: "motion-transfer",
  label: "Motion transfer",
  tab: "motion",
} as const
const SWAP_MODE = {
  id: "object-swap",
  label: "Object swap",
  tab: "edit",
} as const
const RESTYLE_MODE = { id: "restyle", label: "Restyle", tab: "edit" } as const

const meta = {
  id: "genjutsu",
  label: "Genjutsu",
  surface: "video",
  family: "genjutsu",
  provider: "Higgsfield",
  status: "live",
  // No icon: no Higgsfield logo (decisions 13.22).
  badges: ["NEW"],
  // One category per entry: EDIT (model-catalog wants MOTION in Motion Control).
  category: "EDIT",
  tabs: ["edit", "motion"],
  order: 77,
} as const

/** Motion transfer (Motion Control) and object swap (Edit Video) only. */
export const genjutsu = defineModel({
  ...meta,
  description:
    "Rework an existing clip: carry its motion over to your own characters, or swap in different props and products, keeping the original movement and camera work.",
  bestFor:
    "Recasting characters and trading out products or props in footage you already have, at up to 1080p.",
  sources: [docs("motion-transfer"), docs("object-swap")],
  mediaModes: [MOTION_MODE, SWAP_MODE],
  settings: { resolution: settings.resolution },
  workflows: [motionTransfer, objectSwap],
})

/** The installed entry: motion transfer, object swap and Restyle. */
export const genjutsuWithRestyle = defineModel({
  ...meta,
  description:
    "Rework an existing clip: carry its motion over to your own characters, swap in different props and products, or re-render it in a preset style.",
  bestFor:
    "Recasting characters, trading out products or props, and stylized re-renders of footage you already have, keeping its original movement and camera work.",
  sources: [docs("motion-transfer"), docs("object-swap"), docs("restyle")],
  mediaModes: [MOTION_MODE, SWAP_MODE, RESTYLE_MODE],
  settings,
  workflows: [motionTransfer, objectSwap, restyle],
})

const models = [genjutsuWithRestyle]
export default models
