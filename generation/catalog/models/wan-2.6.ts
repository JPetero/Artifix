// Wan 2.6 (Alibaba), docs family `wan-2-6`, 3 workflows, Live:
//   https://docs.higgsfield.ai/docs/models/wan-2-6/text-to-video
//   https://docs.higgsfield.ai/docs/models/wan-2-6/image-to-video
//   https://docs.higgsfield.ai/docs/models/wan-2-6/reference-to-video
// Picker: "Wan 2.6" in Create Video with Text / Start frame (each with an
// optional audio input) and Video references (model-catalog §4.1 row 22,
// §4.4). There is no end frame; start images may be downscaled to a 1,440 px
// longest side by the API.
import { defineModel } from "../defaults"
import { frames, list, single, snakeParams } from "../mappers"
import type { BodyContext, ModelSource, SettingField } from "../types"

const DOCS = "https://docs.higgsfield.ai/docs/models/wan-2-6"
const docs = (page: string): ModelSource => ({
  kind: "docs",
  url: `${DOCS}/${page}`,
})
const PATH = "wan/v2.6"

const settings = {
  // Reference-to-video only.
  aspectRatio: {
    type: "enum",
    values: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    default: "16:9",
  },
  // An integer enum: 5|10|15 here, 5|10 on reference-to-video.
  duration: {
    type: "enum",
    values: ["5", "10", "15"],
    default: "5",
    integer: true,
    labels: { "5": "5s", "10": "10s", "15": "15s" },
  },
  // 480p is image-to-video only (overridden below).
  resolution: { type: "enum", values: ["720p", "1080p"], default: "720p" },
  multiShots: {
    type: "boolean",
    label: "Multi-shot",
    description: "Tell the story in several shots. Also expands the prompt.",
    default: false,
  },
  promptExtend: {
    type: "boolean",
    label: "Expand prompt",
    description: "Let the model rewrite and extend your prompt first.",
    default: false,
    advanced: true,
  },
  // Image-to-video only.
  negativePrompt: {
    type: "text",
    label: "Negative prompt",
    placeholder: "What to keep out of the video",
    advanced: true,
  },
  // The schema allows -1, whose meaning is undocumented, so we never offer it
  // (model-catalog §4.1 rule 3). Text and image-to-video only.
  seed: { type: "seed", min: 0, max: 10000000, advanced: true },
} satisfies Record<string, SettingField>

const frameParams = snakeParams(
  "duration",
  "resolution",
  "multiShots",
  "promptExtend",
  "seed"
)
const audio = { audio: single("audio_url") }

// Usage notes: multi_shots=true also enables prompt_extend, even when it was
// false, so the request says what the API will do.
function multiShotBody({ body }: BodyContext): Record<string, unknown> {
  return body.multi_shots === true ? { ...body, prompt_extend: true } : body
}

export const wan26 = defineModel({
  id: "wan-2.6",
  surface: "video",
  family: "wan-2-6",
  provider: "Alibaba",
  status: "live",
  icon: "wan",
  label: "Wan 2.6",
  description:
    "Alibaba's lower-cost Wan release: 5–15 s clips from text, a still image or up to three reference clips, with an optional audio input and a multi-shot mode.",
  bestFor:
    "Cheap stylized or experimental clips, animating a single still, and re-staging motion from short reference videos.",
  category: "GENERAL",
  tabs: ["create"],
  order: 53,
  sources: [
    docs("text-to-video"),
    docs("image-to-video"),
    docs("reference-to-video"),
  ],
  mediaModes: [
    { id: "frames", label: "Text / Start frame" },
    { id: "references", label: "Video references" },
  ],
  settings,
  workflows: [
    {
      id: "image-to-video",
      label: "Image to video",
      path: `${PATH}/image-to-video`,
      mode: "frames",
      media: { ...frames("image_url"), ...audio },
      requiredRoles: ["start"],
      prompt: { required: true },
      params: { ...frameParams, ...snakeParams("negativePrompt") },
      settings: {
        resolution: {
          ...settings.resolution,
          values: ["480p", "720p", "1080p"],
        },
      },
      body: multiShotBody,
    },
    {
      id: "text-to-video",
      label: "Text to video",
      path: `${PATH}/text-to-video`,
      mode: "frames",
      media: audio,
      prompt: { required: true },
      params: frameParams,
      body: multiShotBody,
    },
    {
      id: "reference-to-video",
      label: "Reference to video",
      path: `${PATH}/reference-to-video`,
      mode: "references",
      // 1–3 clips. No seed, multi-shot, audio or negative prompt here.
      media: { video: list("video_urls", 3) },
      requiredRoles: ["video"],
      prompt: { required: true },
      params: snakeParams("duration", "resolution", "aspectRatio"),
      settings: {
        duration: {
          ...settings.duration,
          values: ["5", "10"],
          labels: { "5": "5s", "10": "10s" },
        },
      },
    },
  ],
})

export default wan26
