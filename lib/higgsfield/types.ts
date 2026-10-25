import "server-only"

/**
 * Docs-derived Higgsfield types (docs/higgsfield-api.md §4–§10). Statuses and
 * webhook bodies are parsed leniently into one normalized result (decision
 * 3.11); see parse.ts.
 */

export const HF_STATUSES = [
  "queued",
  "in_progress",
  "completed",
  "failed",
  "nsfw",
  "canceled",
] as const
export const HF_TERMINAL_STATUSES = [
  "completed",
  "failed",
  "nsfw",
  "canceled",
] as const

export type HfStatus = (typeof HF_STATUSES)[number]
export type HfTerminalStatus = (typeof HF_TERMINAL_STATUSES)[number]

export function isKnownHfStatus(value: string): value is HfStatus {
  return (HF_STATUSES as readonly string[]).includes(value)
}

export function isHfTerminal(value: string): value is HfTerminalStatus {
  return (HF_TERMINAL_STATUSES as readonly string[]).includes(value)
}

export type HfOutputKind = "image" | "video" | "audio"

/** One media output, from `images[]`, `video`, `audio` or `audios[]`. */
export type HfOutput = {
  kind: HfOutputKind
  url: string
  /** Webhook payloads carry it; status responses usually do not. */
  contentType?: string
  /** Batch workflows (Ads Studio) number their images. */
  index?: number
}

/** An extra artifact (`zip`, `mov`, `jsx`, `fbx`, `ply`), shape not documented: kept raw. */
export type HfArtifact = { field: string; value: unknown }

/** A status response or webhook envelope, normalized. Nothing here is trusted for billing. */
export type HfResult = {
  /** Empty when the body carried none. */
  requestId: string
  /** The raw status string. */
  status: string
  /** The status when it is one of the six documented values, else null (alert, non-terminal). */
  known: HfStatus | null
  terminal: boolean
  outputs: HfOutput[]
  artifacts: HfArtifact[]
  /** Batch workflows' unsuccessful slots (`errors[]`), raw. */
  errors: unknown[]
  /** The platform's `error`, as text when it is one. */
  error: string | null
  /** When the outputs stop working (`expires_at`), once finished. */
  expiresAt: Date | null
  /**
   * The field names of the media object (names only, never values), so an
   * operator alert can show the shape of a completion we could not read.
   */
  mediaKeys: string[]
  statusUrl?: string
  cancelUrl?: string
}

/** The submit receipt (docs/higgsfield-api.md §4). */
export type HfSubmitReceipt = {
  requestId: string
  /** Documented as "queued"; a replay can say "queued" for a finished request. */
  status: string
  statusUrl?: string
  cancelUrl?: string
  /** Seconds the request's data is kept after it finishes. */
  expiresAfter?: number
  correlationId?: string
}

export type HfCancelOutcome = "canceled" | "already_started"
export type HfDeleteOutcome = "deleted" | "not_found" | "running"
