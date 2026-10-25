import { join } from "node:path"

/**
 * The admin-local AI clipper (decision 13.42, docs/specs/ai-clipper.md path
 * A). Dev only, like Local GPU mode (13.41), but it needs no ComfyUI: only
 * local ffmpeg and, for transcription, a Python with faster-whisper.
 * Everything lives under LOCAL_GPU_DATA_DIR (default .data/local-gpu):
 * `clipper.json` plus one folder per job under `clipper/`.
 *
 * Read straight from process.env, kept out of the deploy env schema.
 */

export type ClipperConfig = {
  dataDir: string
  /** The Python that has faster-whisper installed. */
  python: string
  /** faster-whisper model size (small or medium on 8 GB). */
  whisperModel: string
  /** cuda | cpu | auto. */
  whisperDevice: string
  /** libx264 by default; h264_nvenc uses the RTX encoder. */
  encoder: "libx264" | "h264_nvenc"
  /** Set when OPENAI_API_KEY is: the LLM edit plan, else the heuristic. */
  openai?: { apiKey: string; baseUrl: string; model: string }
}

export type ClipperAvailability =
  { ok: true; config: ClipperConfig } | { ok: false; reason: "production" }

type Source = Record<string, string | undefined>

export function clipperAvailability(
  source: Source = process.env
): ClipperAvailability {
  if (source.NODE_ENV === "production")
    return { ok: false, reason: "production" }
  const apiKey = source.OPENAI_API_KEY?.trim()
  return {
    ok: true,
    config: {
      dataDir:
        source.LOCAL_GPU_DATA_DIR?.trim() ||
        join(/* turbopackIgnore: true */ process.cwd(), ".data", "local-gpu"),
      python: source.LOCAL_CLIPPER_PYTHON?.trim() || "python",
      whisperModel: source.LOCAL_CLIPPER_WHISPER_MODEL?.trim() || "small",
      whisperDevice: source.LOCAL_CLIPPER_WHISPER_DEVICE?.trim() || "auto",
      encoder:
        source.LOCAL_CLIPPER_ENCODER?.trim() === "h264_nvenc"
          ? "h264_nvenc"
          : "libx264",
      ...(apiKey
        ? {
            openai: {
              apiKey,
              baseUrl: (
                source.OPENAI_API_BASE_URL?.trim() ||
                "https://api.openai.com/v1"
              ).replace(/\/+$/, ""),
              model: source.LOCAL_CLIPPER_OPENAI_MODEL?.trim() || "gpt-5-mini",
            },
          }
        : {}),
    },
  }
}

export const CLIPPER_PRODUCTION_MESSAGE =
  "The local clipper is off in production builds. Run Artifix on your own machine with pnpm dev."

export const RIGHTS_STATEMENT =
  "I own this content or the creator authorized clipping."
