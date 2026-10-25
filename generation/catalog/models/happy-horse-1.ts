// Happy Horse 1.0 (Alibaba), docs family `happy-horse-1`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/happy-horse-1/text-to-video
//   https://docs.higgsfield.ai/docs/models/happy-horse-1/image-to-video
//   https://docs.higgsfield.ai/docs/models/happy-horse-1/reference-to-video
// Picker: "Happy Horse 1.0" in Create Video with Text / Start frame and Image
// references (model-catalog §4.1 row 24, §4.4; a separate entry from
// HappyHorse 1.1, decision 4.5). Its schemas match 1.1
// (`happy-horse-1.1.ts`) except for the 720p default resolution.
import { defineModel } from "../defaults"
import { frames, list, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/happy-horse-1"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})
const PATH = "alibaba/happy-horse"

const settings = {
  // Text-to-video only.
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    default: "16:9",
  },
  // 2–15 on image and reference-to-video, 3–15 on text-to-video.
  duration: { type: "range", min: 2, max: 15, default: 5, unit: "s" },
  resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  seed: { type: "seed", min: 1, max: 2147483646, advanced: true },
} satisfies Record<string, SettingField>

const common = snakeParams("duration", "resolution", "seed")

export const happyHorse1 = defineModel({
  id: "happy-horse-1",
  surface: "video",
  family: "happy-horse-1",
  provider: "Alibaba",
  status: "live",
  icon: "happy-horse",
  label: "Happy Horse 1.0",
  aliases: ["HappyHorse 1.0", "HappyHorse"],
  description:
    "The original HappyHorse release: turn a prompt, a single opening frame or up to nine subject photos into a clip of up to 15 s, with few knobs and 720p output by default.",
  bestFor:
    "Quick text or single-image animations and multi-image subject references when you do not need audio, end frames or advanced knobs.",
  category: "GENERAL",
  tabs: ["create"],
  // HappyHorse 1.1 is listed first (model-catalog §4.4).
  order: 58,
  sources: [
    docs("text-to-video"),
    docs("image-to-video"),
    docs("reference-to-video"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Start frame" },
    { id: "references", label: "Image references" },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: `${PATH}/image-to-video`,
      mode: "frames",
      // One first frame; no end frame and no aspect_ratio.
      media: frames("image_url"),
      requiredRoles: ["start"],
      // Optional here; omitted when blank.
      prompt: { required: false },
      params: common,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: `${PATH}/text-to-video`,
      mode: "frames",
      media: {},
      // Usage notes: an empty prompt is rejected at submission.
      prompt: { required: true },
      params: { ...common, ...snakeParams("aspectRatio") },
      settings: { duration: { ...settings.duration, min: 3 } },
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: `${PATH}/reference-to-video`,
      mode: "references",
      // Usage notes: 1–9 images, enforced at submission although the schema
      // sets no limits. Reference videos are unsupported.
      media: { reference: list("image_urls", 9) },
      requiredRoles: ["reference"],
      prompt: { required: true },
      params: common,
    },
  ],
})

export default happyHorse1
