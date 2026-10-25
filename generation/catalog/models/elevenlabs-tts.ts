// ElevenLabs Text to Speech, direct provider `elevenlabs` (decision 13.33), Live:
//   https://api.elevenlabs.io/openapi.json (POST /v1/text-to-speech/{voice_id},
//   GET /v2/voices)
//   https://elevenlabs.io/docs/overview/models (model ids and limits)
// Record `elevenlabs/text-to-speech` in docs/provider-model-schemas.json
// (retrieved 2026-10-25). Synchronous: the answer is the MP3 itself
// (default output_format mp3_44100_128). The prompt is the text spoken,
// capped at 5,000 characters for every model (the models page allows
// 10,000 for v4 and Multilingual v2, 40,000 for Flash v2.5). The voice
// comes from the account's voice list (lookup `elevenlabs-voices`, served
// by our /api/lookups route with the server's key) and travels as the
// `voice_id` path parameter. Voice settings are omitted until set, so the
// voice's own saved settings apply.
import { defineModel } from "../defaults"
import type { BodyContext } from "../types"

function speechBody({ prompt, settings }: BodyContext) {
  const voiceSettings = {
    ...(settings.stability !== undefined
      ? { stability: settings.stability }
      : {}),
    ...(settings.similarityBoost !== undefined
      ? { similarity_boost: settings.similarityBoost }
      : {}),
  }
  return {
    voice_id: settings.voiceId,
    text: prompt,
    model_id: settings.model,
    ...(Object.keys(voiceSettings).length
      ? { voice_settings: voiceSettings }
      : {}),
    ...(settings.seed !== undefined ? { seed: settings.seed } : {}),
  }
}

export const elevenLabsSpeech = defineModel({
  id: "elevenlabs-tts",
  surface: "audio",
  label: "ElevenLabs Speech",
  family: "elevenlabs-text-to-speech",
  provider: "ElevenLabs",
  platform: "elevenlabs",
  status: "live",
  description:
    "Lifelike voiceover from text in your choice of ElevenLabs voices and models.",
  bestFor:
    "Narration, ads, explainers and character lines, from quick drafts on Flash to expressive reads on v4.",
  badges: ["NEW"],
  category: "GENERAL",
  tabs: ["create"],
  order: 1,
  aliases: ["Text to speech", "TTS", "Voiceover", "Eleven v4"],
  sources: [
    { kind: "docs", url: "https://api.elevenlabs.io/openapi.json" },
    { kind: "docs", url: "https://elevenlabs.io/docs/overview/models" },
  ],
  settings: {
    voiceId: {
      type: "lookup",
      source: "elevenlabs-voices",
      label: "Voice",
      required: true,
    },
    model: {
      type: "enum",
      values: [
        "eleven_v4",
        "eleven_v4_turbo",
        "eleven_multilingual_v2",
        "eleven_flash_v2_5",
      ],
      default: "eleven_v4",
      labels: {
        eleven_v4: "Eleven v4",
        eleven_v4_turbo: "Eleven v4 Turbo",
        eleven_multilingual_v2: "Multilingual v2",
        eleven_flash_v2_5: "Flash v2.5",
      },
      description:
        "v4 for the most expressive reads, Turbo and Flash for speed and half the price.",
    },
    stability: {
      type: "range",
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.5,
      noDefault: true,
      advanced: true,
      description:
        "Lower is more emotional and varied, higher is steadier. Unset uses the voice's own setting.",
    },
    similarityBoost: {
      type: "range",
      label: "Similarity",
      min: 0,
      max: 1,
      step: 0.05,
      default: 0.75,
      noDefault: true,
      advanced: true,
      description: "How closely the read sticks to the original voice.",
    },
    seed: {
      type: "seed",
      min: 0,
      max: 4_294_967_295,
      advanced: true,
      description: "Best-effort repeatability. Leave empty for a random seed.",
    },
  },
  workflows: [
    {
      id: "text-to-speech",
      label: "Text to speech",
      path: "elevenlabs/text-to-speech",
      media: {},
      prompt: { required: true, maxLength: 5000, field: "text" },
      params: {},
      uses: ["voiceId", "model", "stability", "similarityBoost", "seed"],
      body: speechBody,
    },
  ],
})

const models = [elevenLabsSpeech]
export default models
