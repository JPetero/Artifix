// HappyHorse 1.1 (Alibaba), docs family `happy-horse-1-1`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/happy-horse-1-1/text-to-video
//   https://docs.higgsfield.ai/docs/models/happy-horse-1-1/image-to-video
//   https://docs.higgsfield.ai/docs/models/happy-horse-1-1/reference-to-video
// Picker: "HappyHorse 1.1" in Create Video with Text / Start frame and Image
// references (model-catalog §4.1 row 23, §4.4; a separate entry from
// Happy Horse 1.0, decision 4.5). Its schemas match 1.0
// (`happy-horse-1.ts`) except for the 1080p default resolution.
import { defineModel } from "../defaults"
import { frames, list, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/happy-horse-1-1"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})
const PATH = "alibaba/happy-horse/v1.1"

const settings = {
  // Text-to-video only.
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    default: "16:9",
  },
  // 2–15 on image and reference-to-video, 3–15 on text-to-video.
  duration: { type: "range", min: 2, max: 15, default: 5, unit: "s" },
  // 1080p is the documented default on every 1.1 endpoint (decision 13.12:
  // API defaults).
  resolution: { type: "enum", values: ["720p", "1080p"], default: "1080p" },
  seed: { type: "seed", min: 1, max: 2147483646, advanced: true },
} satisfies Record<string, SettingField>

const common = snakeParams("duration", "resolution", "seed")

export const happyHorse11 = defineModel({
  id: "happy-horse-1.1",
  surface: "video",
  family: "happy-horse-1-1",
  provider: "Alibaba",
  status: "live",
  icon: "happy-horse",
  label: "HappyHorse 1.1",
  aliases: ["Happy Horse 1.1", "HappyHorse"],
  description:
    "HappyHorse 1.1, the refreshed release: the same text, start-image and up-to-nine-reference-image workflows as 1.0, rendering at 1080p by default.",
  bestFor:
    "Simple, sharp text or image animations and multi-image subject references with minimal setup.",
  category: "GENERAL",
  tabs: ["create"],
  // Listed before Happy Horse 1.0 (model-catalog §4.4).
  order: 57,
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

export default happyHorse11
