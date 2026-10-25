import { join } from "node:path"

import { paidApisAllowed } from "@/lib/local-tools"

/**
 * The admin movie creator (decision 13.43). Dev only, like Local GPU mode
 * (13.41) and the clipper (13.42): job records and assembled movies live
 * under LOCAL_GPU_DATA_DIR (default .data/local-gpu) in `movies.json` and
 * `movies/<id>/`. Shots run through the normal cloud generation pipeline as
 * the admin (waived, 13.28), or through Local GPU mode when LOCAL_GPU_URL is
 * set. Read straight from process.env, kept out of the deploy env schema.
 *
 * Local-only by default (decision 13.44): shots only from Local GPU (Wan),
 * the heuristic scene plan, Piper voices for narration (`LOCAL_TTS_PYTHON`,
 * voices in `<dataDir>/voices`) and music from your own files in
 * `<dataDir>/music`. LOCAL_TOOLS_PAID_APIS=1 brings back cloud shots, the
 * OpenAI plan and ElevenLabs narration and music.
 */

export type MovieConfig = {
  dataDir: string
  /** No paid API at all: local shots, Piper narration, your music files. */
  localOnly: boolean
  /** The Python with piper-tts installed (local narration). */
  ttsPython: string
  /** Piper voices: `<name>.onnx` plus `<name>.onnx.json`. */
  voicesDir: string
  /** Your own music (MP3, WAV, M4A, OGG, FLAC) for local movies. */
  musicDir: string
  /** Paid mode with OPENAI_API_KEY: the LLM scene plan, else the heuristic. */
  openai?: { apiKey: string; baseUrl: string; model: string }
}

export type MovieAvailability =
  { ok: true; config: MovieConfig } | { ok: false; reason: "production" }

export function movieAvailability(
  source: Record<string, string | undefined> = process.env
): MovieAvailability {
  if (source.NODE_ENV === "production")
    return { ok: false, reason: "production" }
  const localOnly = !paidApisAllowed(source)
  const apiKey = localOnly ? undefined : source.OPENAI_API_KEY?.trim()
  const dataDir =
    source.LOCAL_GPU_DATA_DIR?.trim() ||
    join(/* turbopackIgnore: true */ process.cwd(), ".data", "local-gpu")
  return {
    ok: true,
    config: {
      dataDir,
      localOnly,
      ttsPython:
        source.LOCAL_TTS_PYTHON?.trim() ||
        source.LOCAL_CLIPPER_PYTHON?.trim() ||
        "python",
      voicesDir: source.LOCAL_TTS_VOICES_DIR?.trim() || join(dataDir, "voices"),
      musicDir: join(dataDir, "music"),
      ...(apiKey
        ? {
            openai: {
              apiKey,
              baseUrl: (
                source.OPENAI_API_BASE_URL?.trim() ||
                "https://api.openai.com/v1"
              ).replace(/\/+$/, ""),
              model: source.MOVIE_OPENAI_MODEL?.trim() || "gpt-5-mini",
            },
          }
        : {}),
    },
  }
}

export const MOVIE_PRODUCTION_MESSAGE =
  "The movie creator is off in production builds. Run Artifix on your own machine with pnpm dev."

export const LOCAL_MOVIE_DISCLAIMER =
  "I understand every shot is rendered on this PC (free, but long movies can take hours), that the model may drift between shots so characters and settings can change, and that stopping keeps the finished shots."

export const MOVIE_DISCLAIMER =
  "I understand each shot is a separate generation billed at its list price by the provider (waived for admins here), that models may drift between shots so characters and settings can change, and that stopping keeps the finished shots."

export const LOCAL_SFW_NOTICE =
  "Safe for work only. Shots render on this PC under the Local GPU rules: prompts suggesting minors are refused; no real people without consent or public figures."

export const SFW_NOTICE =
  "Safe for work only. Every shot, voice line and track goes through the providers' normal moderation; no real people without consent, public figures or minors."
