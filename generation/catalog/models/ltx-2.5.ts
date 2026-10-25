// LTX-2.5 (Lightricks), docs family `ltx-2-5`, 4 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/ltx-2-5/image-to-video-fast
//   https://docs.higgsfield.ai/docs/models/ltx-2-5/text-to-video-fast
//   https://docs.higgsfield.ai/docs/models/ltx-2-5/image-to-video-pro
//   https://docs.higgsfield.ai/docs/models/ltx-2-5/text-to-video-pro
// Picker: "LTX-2.5 Fast" and "LTX-2.5 Pro" in Create Video, two entries
// because their frame rates and resolutions differ (model-catalog §4.1 rows
// 29–30, §4.4, decision 4.5). A start frame (± end frame) routes to
// image-to-video. Replaces the template's `ltx-2.5-fast.ts` and
// `ltx-2.5-pro.ts`, whose `t2v()` paths silently dropped start frames.
import { defineModel } from "../defaults"
import { frames, snakeParams } from "../mappers"
import { NONE } from "../types"
import type {
  EnumField,
  ModelSource,
  PromptRule,
  SettingField,
  Workflow,
} from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/ltx-2-5"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})

const common = {
  // Sets the output size even when a frame is attached.
  aspectRatio: { type: "enum", values: ["16:9", "9:16"], default: "16:9" },
  // Required by the schema (the server fills 6), so it is always sent.
  duration: {
    type: "enum",
    values: ["6", "8", "10"],
    default: "6",
    integer: true,
    labels: { "6": "6s", "8": "8s", "10": "10s" },
  },
  generateAudio: { type: "boolean", default: true },
  // No default: "None" omits it (rule 2).
  cameraMovement: {
    type: "enum",
    values: [
      "dolly_in",
      "dolly_out",
      "dolly_left",
      "dolly_right",
      "jib_up",
      "jib_down",
      "static",
      "focus_shift",
    ],
    default: NONE,
    noDefault: true,
    noneLabel: "None",
    labels: {
      dolly_in: "Dolly in",
      dolly_out: "Dolly out",
      dolly_left: "Dolly left",
      dolly_right: "Dolly right",
      jib_up: "Jib up",
      jib_down: "Jib down",
      static: "Static",
      focus_shift: "Focus shift",
    },
  },
} satisfies Record<string, SettingField>

/** Frames per second, sent as a JSON number; 25 is the default on both tiers. */
function fps(values: readonly string[]): EnumField {
  return {
    type: "enum",
    label: "Frame rate",
    values,
    default: "25",
    integer: true,
    labels: Object.fromEntries(values.map((v) => [v, `${v} fps`])),
  }
}

const params = snakeParams(
  "aspectRatio",
  "duration",
  "fps",
  "resolution",
  "generateAudio",
  "cameraMovement"
)
const prompt: PromptRule = { required: true, minLength: 2, maxLength: 5000 }

function workflows(paths: {
  image: string
  text: string
}): readonly [Workflow, Workflow] {
  return [
    {
      id: "image-to-video",
      label: "Image to video",
      path: paths.image,
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      prompt,
      params,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: paths.text,
      media: {},
      prompt,
      params,
    },
  ]
}

const meta = {
  surface: "video",
  family: "ltx-2-5",
  provider: "Lightricks",
  status: "live",
  category: "GENERAL",
  tabs: ["create"],
  icon: "ltx",
} as const

export const ltx25Fast = defineModel({
  ...meta,
  id: "ltx-2.5-fast",
  label: "LTX-2.5 Fast",
  description:
    "Lightricks' quicker LTX-2.5 tier: 6, 8 or 10 s clips from text or start/end frames, with generated sound, preset camera moves and up to 4K at 50 fps.",
  bestFor:
    "Quick drafts and iterations, and the only LTX tier for 2K, 4K or 48 fps.",
  aliases: ["LTX 2.5 Fast"],
  badges: ["FAST", "4K", "AUDIO"],
  order: 74,
  sources: [docs("image-to-video-fast"), docs("text-to-video-fast")],
  settings: {
    ...common,
    fps: fps(["24", "25", "48", "50"]),
    resolution: {
      type: "enum",
      values: ["720p", "1080p", "2k", "4k"],
      default: "720p",
      labels: { "2k": "2K", "4k": "4K" },
    },
  },
  workflows: workflows({
    image: "lightricks/ltx-2.5/image-to-video/fast",
    text: "lightricks/ltx-2.5/text-to-video/fast",
  }),
})

export const ltx25Pro = defineModel({
  ...meta,
  id: "ltx-2.5-pro",
  label: "LTX-2.5 Pro",
  description:
    "Lightricks' higher-quality LTX-2.5 tier: 6, 8 or 10 s clips from text or start/end frames, with generated sound, preset camera moves and a selectable frame rate.",
  bestFor:
    "Higher-quality 720p or 1080p renders when the look matters more than speed.",
  aliases: ["LTX 2.5 Pro"],
  badges: ["AUDIO"],
  order: 75,
  sources: [docs("image-to-video-pro"), docs("text-to-video-pro")],
  settings: {
    ...common,
    // 48 fps, 2k and 4k are Fast-only.
    fps: fps(["24", "25", "50"]),
    resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  },
  workflows: workflows({
    image: "lightricks/ltx-2.5/image-to-video/pro",
    text: "lightricks/ltx-2.5/text-to-video/pro",
  }),
})

const models = [ltx25Fast, ltx25Pro]
export default models
