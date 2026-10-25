// ElevenLabs Music, direct provider `elevenlabs` (decision 13.33), Live:
//   https://api.elevenlabs.io/openapi.json (POST /v1/music)
//   https://elevenlabs.io/docs/overview/models (music_v2_5, recommended)
//   https://elevenlabs.io/docs/eleven-api/guides/cookbooks/music (refusals)
// Record `elevenlabs/music` in docs/provider-model-schemas.json (retrieved
// 2026-10-25). Synchronous: the answer is the song itself, asked for as
// mp3_44100_128 (the default "auto" leaves the format open). The length is
// always sent (3 s–5 min, our cap within the documented 3 s–10 min), since
// the price is per second. A prompt naming an artist or quoting lyrics is
// refused as `bad_prompt`, which we show as blocked. `seed` is left out:
// the reference says it cannot be used with a prompt.
import { defineModel } from "../defaults"
import type { BodyContext } from "../types"

function musicBody({ prompt, settings }: BodyContext) {
  return {
    prompt,
    music_length_ms: Math.round(Number(settings.duration) * 1000),
    force_instrumental: settings.instrumental,
    model_id: "music_v2_5",
    output_format: "mp3_44100_128",
  }
}

export const elevenLabsMusic = defineModel({
  id: "elevenlabs-music",
  surface: "audio",
  label: "ElevenLabs Music",
  family: "elevenlabs-music",
  provider: "ElevenLabs",
  platform: "elevenlabs",
  status: "live",
  description:
    "Full songs or instrumentals from a text brief, cleared for commercial use.",
  bestFor:
    "Background scores, jingles and tracks with vocals in any genre, from a few seconds to five minutes.",
  category: "GENERAL",
  tabs: ["create"],
  order: 3,
  aliases: ["Music", "Song", "Eleven Music"],
  sources: [
    { kind: "docs", url: "https://api.elevenlabs.io/openapi.json" },
    { kind: "docs", url: "https://elevenlabs.io/docs/overview/models" },
    {
      kind: "docs",
      url: "https://elevenlabs.io/docs/eleven-api/guides/cookbooks/music",
    },
  ],
  settings: {
    duration: {
      type: "range",
      min: 3,
      max: 300,
      step: 1,
      default: 30,
      unit: "s",
      label: "Length",
    },
    instrumental: {
      type: "boolean",
      default: false,
      description: "Guarantees a track with no vocals.",
    },
  },
  workflows: [
    {
      id: "music",
      label: "Music",
      path: "elevenlabs/music",
      media: {},
      prompt: { required: true, maxLength: 4100 },
      params: {},
      uses: ["duration", "instrumental"],
      body: musicBody,
    },
  ],
})

const models = [elevenLabsMusic]
export default models
