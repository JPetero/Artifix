import { join } from "node:path"

/**
 * Local GPU mode (decision 13.41): an admin-only studio driving the owner's
 * own ComfyUI (their PC or a rented GPU server). It exists only when
 * LOCAL_GPU_URL is set and never in a production build; everything it
 * makes stays under LOCAL_GPU_DATA_DIR (default .data/local-gpu, gitignored).
 *
 * Read straight from process.env (like lib/security/csp.ts) so the feature
 * stays out of the deploy env schema: it is never configured on Vercel.
 */

export type LocalGpuConfig = {
  /** ComfyUI base URL without a trailing slash. */
  url: string
  /** Optional secret for a reverse proxy in front of a rented server. */
  token?: string
  /** Absolute directory for jobs, uploads and outputs. */
  dataDir: string
  /** Where Export copies finished outputs (LOCAL_GPU_EXPORT_DIR). */
  exportDir: string
  /** Prompts in ComfyUI at once (LOCAL_GPU_MAX_IN_FLIGHT, 1–4, default 1). */
  maxInFlight: number
}

export type LocalGpuAvailability =
  | { ok: true; config: LocalGpuConfig }
  | { ok: false; reason: "production" | "unconfigured" | "invalid-url" }

type Source = Record<string, string | undefined>

export function localGpuAvailability(
  source: Source = process.env
): LocalGpuAvailability {
  if (source.NODE_ENV === "production")
    return { ok: false, reason: "production" }
  const raw = source.LOCAL_GPU_URL?.trim()
  if (!raw) return { ok: false, reason: "unconfigured" }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, reason: "invalid-url" }
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return { ok: false, reason: "invalid-url" }
  const token = source.LOCAL_GPU_TOKEN?.trim() || undefined
  const dataDir =
    source.LOCAL_GPU_DATA_DIR?.trim() ||
    join(/* turbopackIgnore: true */ process.cwd(), ".data", "local-gpu")
  const exportDir =
    source.LOCAL_GPU_EXPORT_DIR?.trim() || join(dataDir, "exports")
  const inFlight = Number(source.LOCAL_GPU_MAX_IN_FLIGHT ?? 1)
  const maxInFlight = Number.isInteger(inFlight)
    ? Math.min(4, Math.max(1, inFlight))
    : 1
  return {
    ok: true,
    config: {
      url: url.href.replace(/\/+$/, ""),
      token,
      dataDir,
      exportDir,
      maxInFlight,
    },
  }
}

export const UNAVAILABLE_MESSAGES = {
  production:
    "Local GPU mode is off in production builds. Run Artifix on your own machine with pnpm dev.",
  unconfigured:
    "Local GPU mode is not configured. Set LOCAL_GPU_URL (your ComfyUI address) in .env.local; see docs/local-gpu.md.",
  "invalid-url":
    "LOCAL_GPU_URL must be an http(s) URL such as http://127.0.0.1:8188.",
} as const
