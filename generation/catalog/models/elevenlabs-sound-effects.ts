// ElevenLabs Sound Effects, direct provider `elevenlabs` (decision 13.33), Live:
//   https://api.elevenlabs.io/openapi.json (POST /v1/sound-generation)
//   https://elevenlabs.io/docs/overview/models (eleven_text_to_sound_v2)
// Record `elevenlabs/sound-generation` in docs/provider-model-schemas.json
// (retrieved 2026-10-25). Synchronous: the answer is the MP3 itself. The
// duration (0.5–30 s) is always sent: the API would otherwise guess one,
// and the price is per second. The description is our 1,000-character cap
// (the API sets none).
import { defineModel } from "../defaults"
import type { BodyContext } from "../types"

function soundBody({ prompt, settings }: BodyContext) {
  return {
    text: prompt,
    duration_seconds: settings.duration,
    loop: settings.loop,
    ...(settings.promptInfluence !== undefined
      ? { prompt_influence: settings.promptInfluence }
      : {}),
    model_id: "eleven_text_to_sound_v2",
  }
}

export const elevenLabsSoundEffects = defineModel({
  id: "elevenlabs-sound-effects",
  surface: "audio",
  label: "ElevenLabs Sound Effects",
  family: "elevenlabs-sound-effects",
  provider: "ElevenLabs",
  platform: "elevenlabs",
  status: "live",
  description:
    "Sound effects, foley and ambience from a short description, up to 30 seconds.",
  bestFor:
    "Whooshes, impacts, footsteps, room tone and seamless loops for edits, games and UI.",
  category: "GENERAL",
  tabs: ["create"],
  order: 2,
  aliases: ["SFX", "Sound effects", "Foley"],
  sources: [
    { kind: "docs", url: "https://api.elevenlabs.io/openapi.json" },
    { kind: "docs", url: "https://elevenlabs.io/docs/overview/models" },
  ],
  settings: {
    duration: {
      type: "range",
      min: 0.5,
      max: 30,
      step: 0.5,
      default: 5,
      unit: "s",
    },
    loop: {
      type: "boolean",
      default: false,
      description: "Makes the sound loop smoothly.",
    },
    promptInfluence: {
      type: "range",
      label: "Prompt influence",
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.3,
      noDefault: true,
      advanced: true,
      description:
        "Higher follows the description more closely and varies less.",
    },
  },
  workflows: [
    {
      id: "sound-generation",
      label: "Sound effect",
      path: "elevenlabs/sound-generation",
      media: {},
      prompt: { required: true, maxLength: 1000, field: "text" },
      params: {},
      uses: ["duration", "loop", "promptInfluence"],
      body: soundBody,
    },
  ],
})

const models = [elevenLabsSoundEffects]
export default models
