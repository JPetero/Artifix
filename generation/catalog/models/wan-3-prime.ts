// Wan 3.0 Prime (Alibaba), docs family `wan-3-prime`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/wan-3-prime/text-to-video
//   https://docs.higgsfield.ai/docs/models/wan-3-prime/image-to-video
//   https://docs.higgsfield.ai/docs/models/wan-3-prime/reference-to-video
// Picker: "Wan 3.0 Prime" in Create Video with Text / Frames and References
// (model-catalog §4.1 row 20, §4.4). Its schemas are identical to Wan 3.0
// (`wan-3.ts`); keep the two files in step. The docs do not say how Prime's
// output differs; the public console prices it at about 1.4× Wan 3.0.
//
// Reference-to-video fields we do not offer yet:
// - `file_url` (one docx/xlsx/pptx/pdf/md document) needs a document media
//   role and upload type, which the catalog contract does not have.
// - `link_url` (any public web page) would make Higgsfield fetch a URL we did
//   not issue, which decision 8.3 forbids.
// Either one forces `enable_thinking` on; without them it is a plain switch.
import { defineModel } from "../defaults"
import { frames, list, snakeParams } from "../mappers"
import type { ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/wan-3-prime"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})
const PATH = "alibaba/wan-3.0-prime"

// Identical on all three endpoints.
const settings = {
  // What "adaptive" does is undocumented; it is the API default.
  aspectRatio: {
    type: "enum",
    values: ["16:9", "4:3", "1:1", "3:4", "9:16", "adaptive"],
    default: "adaptive",
    labels: { adaptive: "Adaptive" },
  },
  duration: { type: "range", min: 2, max: 30, default: 5, unit: "s" },
  resolution: {
    type: "enum",
    values: ["480p", "720p", "1080p"],
    default: "1080p",
  },
  generateAudio: { type: "boolean", label: "Sound", default: true },
  enableThinking: { type: "boolean", label: "Deep thinking", default: false },
  // Usage notes: a seed of 0 is accepted but not forwarded, so 0 means
  // random and is omitted (model-catalog §4.1 rule 3).
  seed: {
    type: "seed",
    min: 0,
    max: 2147483647,
    omitZero: true,
    advanced: true,
  },
} satisfies Record<string, SettingField>

const params = snakeParams(
  "aspectRatio",
  "duration",
  "resolution",
  "generateAudio",
  "enableThinking",
  "seed"
)

export const wan3Prime = defineModel({
  id: "wan-3-prime",
  surface: "video",
  family: "wan-3-prime",
  provider: "Alibaba",
  status: "live",
  icon: "wan",
  label: "Wan 3.0 Prime",
  description:
    "The premium tier of Wan 3.0 with identical controls: a prompt, first/last frames, or mixed image, clip and audio references, with native sound and clips up to 30 s.",
  bestFor: "Final renders on the higher Wan 3.0 tier.",
  badges: ["AUDIO"],
  category: "GENERAL",
  tabs: ["create"],
  order: 51,
  sources: [
    docs("text-to-video"),
    docs("image-to-video"),
    docs("reference-to-video"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Frames" },
    { id: "references", label: "References" },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: `${PATH}/image-to-video`,
      mode: "frames",
      media: frames("image_url", "end_image_url"),
      requiredRoles: ["start"],
      prompt: { required: true },
      params,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: `${PATH}/text-to-video`,
      mode: "frames",
      media: {},
      prompt: { required: true },
      params,
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: `${PATH}/reference-to-video`,
      mode: "references",
      // Clips are 1–30 s each and 30 s in total, audio 30 s in total (usage
      // notes); attachments carry no duration yet, so the API checks those.
      media: {
        reference: list("image_urls", 10),
        video: list("video_urls", 5),
        audio: list("audio_urls", 5, ["wav", "mp3"]),
      },
      // The schema allows no references, but then text-to-video is the
      // right endpoint, so this mode needs at least one (model-catalog §4.4).
      requireAnyOf: ["reference", "video", "audio"],
      prompt: { required: true },
      params,
    },
  ],
})

export default wan3Prime
