import { readdir } from "node:fs/promises"
import { extname } from "node:path"

import type { ApiWorkflow } from "@/lib/local-gpu/workflows"

/**
 * Background music for edited shorts (decision 13.57). Tracks live in the
 * music library folder (`<dataDir>/music`); file names start with their mood
 * ("hype-…", "chill-…"). The library is filled at $0 by ACE-Step 1.5 XL
 * (MIT license) on the owner's GPU, so every track is original and safe from
 * copyright claims on TikTok, Reels and Shorts. The graph follows ComfyUI's
 * official `audio_ace_step1_5_xl_base` template (50 steps, CFG 6, euler,
 * AuraFlow shift 3), instrumental only.
 */

export const MUSIC_MOODS = {
  hype: {
    tags: "High-energy phonk trap instrumental at 140 BPM, punchy 808 bass, crisp hi-hats, cowbell melody, aggressive and confident, made for gaming highlight clips, no vocals",
    bpm: 140,
    key: "F minor",
  },
  chill: {
    tags: "Warm lo-fi hip hop instrumental at 85 BPM, dusty drums, mellow electric piano chords, soft vinyl texture, relaxed and friendly, no vocals",
    bpm: 85,
    key: "D major",
  },
  cinematic: {
    tags: "Epic cinematic trailer instrumental at 100 BPM, driving taiko drums, tense string ostinato, deep brass hits, rising tension, no vocals",
    bpm: 100,
    key: "D minor",
  },
  emotional: {
    tags: "Emotional cinematic piano instrumental at 70 BPM, soft felt piano melody, warm sustained strings, melancholic and hopeful, slow build, no vocals",
    bpm: 70,
    key: "A minor",
  },
  funny: {
    tags: "Playful quirky comedy instrumental at 120 BPM, pizzicato strings, bouncy bassoon, light percussion and whistles, cheeky and upbeat, no vocals",
    bpm: 120,
    key: "C major",
  },
} as const

export type MusicMood = keyof typeof MUSIC_MOODS
export const MUSIC_MOOD_IDS = Object.keys(MUSIC_MOODS) as MusicMood[]
export type MusicChoice = MusicMood | "auto" | "none"

const AUDIO = new Set([".mp3", ".flac", ".wav", ".m4a", ".ogg"])

/** Library tracks by mood (from the file name prefix). */
export async function listMusic(
  dir: string
): Promise<Record<MusicMood, string[]>> {
  const out = Object.fromEntries(
    MUSIC_MOOD_IDS.map((m) => [m, [] as string[]])
  ) as Record<MusicMood, string[]>
  let files: string[] = []
  try {
    files = await readdir(dir)
  } catch {
    return out
  }
  for (const file of files.sort()) {
    if (!AUDIO.has(extname(file).toLowerCase())) continue
    const mood = MUSIC_MOOD_IDS.find((m) => file.toLowerCase().startsWith(m))
    if (mood) out[mood].push(file)
  }
  return out
}

/**
 * The mood for a short: loud, dense moments get "hype", quiet ones "chill".
 * `energy` is RMS loudness per second (0..1) over the short's source span.
 */
export function moodFor(energy: number[], wordsPerSecond: number): MusicMood {
  const avg = energy.length
    ? energy.reduce((a, b) => a + b, 0) / energy.length
    : 0
  if (avg > 0.35 || wordsPerSecond > 3) return "hype"
  if (avg < 0.12 && wordsPerSecond < 1.5) return "chill"
  return "cinematic"
}

/** A track for the mood, falling back to any track; null when empty. */
export function pickTrack(
  library: Record<MusicMood, string[]>,
  mood: MusicMood,
  seed: number
): string | null {
  const pool = library[mood].length
    ? library[mood]
    : MUSIC_MOOD_IDS.flatMap((m) => library[m])
  return pool.length ? pool[Math.abs(seed) % pool.length]! : null
}

/** The ACE-Step 1.5 XL graph for one instrumental track. */
export function buildMusicWorkflow(o: {
  mood: MusicMood
  seconds: number
  seed: number
  prefix: string
}): ApiWorkflow {
  const m = MUSIC_MOODS[o.mood]
  return {
    "104": {
      class_type: "UNETLoader",
      inputs: {
        unet_name: "acestep_v1.5_xl_base_bf16.safetensors",
        weight_dtype: "default",
      },
    },
    "106": {
      class_type: "VAELoader",
      inputs: { vae_name: "ace_1.5_vae.safetensors" },
    },
    "105": {
      class_type: "DualCLIPLoader",
      inputs: {
        clip_name1: "qwen_0.6b_ace15.safetensors",
        clip_name2: "qwen_4b_ace15.safetensors",
        type: "ace",
        device: "default",
      },
    },
    "94": {
      class_type: "TextEncodeAceStepAudio1.5",
      inputs: {
        clip: ["105", 0],
        tags: m.tags,
        lyrics: "[Instrumental]",
        seed: o.seed,
        bpm: m.bpm,
        duration: o.seconds,
        timesignature: "4",
        language: "en",
        keyscale: m.key,
        generate_audio_codes: true,
        cfg_scale: 2,
        temperature: 0.85,
        top_p: 0.9,
        top_k: 0,
        min_p: 0,
      },
    },
    "98": {
      class_type: "EmptyAceStep1.5LatentAudio",
      inputs: { seconds: o.seconds, batch_size: 1 },
    },
    "78": {
      class_type: "ModelSamplingAuraFlow",
      inputs: { model: ["104", 0], shift: 3 },
    },
    "47": {
      class_type: "ConditioningZeroOut",
      inputs: { conditioning: ["94", 0] },
    },
    "3": {
      class_type: "KSampler",
      inputs: {
        seed: o.seed,
        steps: 50,
        cfg: 6,
        sampler_name: "euler",
        scheduler: "simple",
        denoise: 1,
        model: ["78", 0],
        positive: ["94", 0],
        negative: ["47", 0],
        latent_image: ["98", 0],
      },
    },
    "18": {
      class_type: "VAEDecodeAudio",
      inputs: { samples: ["3", 0], vae: ["106", 0] },
    },
    "111": {
      class_type: "SaveAudio",
      inputs: { audio: ["18", 0], filename_prefix: o.prefix },
    },
  }
}

/** Model files for the music generator (about 20 GB), for setup messages. */
export const MUSIC_FILES = [
  "diffusion_models/acestep_v1.5_xl_base_bf16.safetensors",
  "text_encoders/qwen_0.6b_ace15.safetensors",
  "text_encoders/qwen_4b_ace15.safetensors",
  "vae/ace_1.5_vae.safetensors",
].map(
  (path) =>
    `https://huggingface.co/Comfy-Org/ace_step_1.5_ComfyUI_files/resolve/main/split_files/${path}`
)
