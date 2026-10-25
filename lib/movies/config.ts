import { join } from "node:path"

/**
 * The admin movie creator (decision 13.43). Dev only, like Local GPU mode
 * (13.41) and the clipper (13.42): job records and assembled movies live
 * under LOCAL_GPU_DATA_DIR (default .data/local-gpu) in `movies.json` and
 * `movies/<id>/`. Shots run through the normal cloud generation pipeline as
 * the admin (waived, 13.28), or through Local GPU mode when LOCAL_GPU_URL is
 * set. Read straight from process.env, kept out of the deploy env schema.
 */

export type MovieConfig = {
  dataDir: string
  /** Set when OPENAI_API_KEY is: the LLM scene plan, else the heuristic. */
  openai?: { apiKey: string; baseUrl: string; model: string }
}

export type MovieAvailability =
  { ok: true; config: MovieConfig } | { ok: false; reason: "production" }

export function movieAvailability(
  source: Record<string, string | undefined> = process.env
): MovieAvailability {
  if (source.NODE_ENV === "production")
    return { ok: false, reason: "production" }
  const apiKey = source.OPENAI_API_KEY?.trim()
  return {
    ok: true,
    config: {
      dataDir:
        source.LOCAL_GPU_DATA_DIR?.trim() ||
        join(/* turbopackIgnore: true */ process.cwd(), ".data", "local-gpu"),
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

export const MOVIE_DISCLAIMER =
  "I understand each shot is a separate generation billed at its list price by the provider (waived for admins here), that models may drift between shots so characters and settings can change, and that stopping keeps the finished shots."

export const SFW_NOTICE =
  "Safe for work only. Every shot, voice line and track goes through the providers' normal moderation; no real people without consent, public figures or minors."
