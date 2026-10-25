import "server-only"

import { asRecord, HiggsfieldError, stringField } from "./errors"
import {
  isHfTerminal,
  isKnownHfStatus,
  type HfArtifact,
  type HfOutput,
  type HfOutputKind,
  type HfResult,
  type HfSubmitReceipt,
} from "./types"

/**
 * Lenient parsers (decision 3.11). `openapi.json` declares `MediaOutput` with
 * only `url` and `additionalProperties: false`, but webhooks add
 * `content_type` and Ads Studio adds `index`, so unknown keys are tolerated
 * and media is normalized into one output list:
 *
 * - images first (sorted by `index` when present), then `video`, then
 *   `audio` and `audios[]` (de-duplicated by URL);
 * - `zip`, `mov`, `jsx`, `fbx`, `ply` kept raw as artifacts;
 * - `errors[]` kept raw; `error` as text when it is one;
 * - `expires_at` as a Date.
 *
 * Status responses carry media at the top level, webhooks under `payload`.
 */

const ARTIFACT_FIELDS = ["zip", "mov", "jsx", "fbx", "ply"] as const

export function parseSubmitReceipt(
  payload: unknown,
  correlationId?: string
): HfSubmitReceipt {
  const data = asRecord(payload)
  const requestId = stringField(data, "request_id")?.trim()
  if (!requestId)
    throw new HiggsfieldError({
      kind: "invalid_response",
      status: 200,
      body: null,
      ...(correlationId ? { correlationId } : {}),
    })
  const statusUrl = stringField(data, "status_url")
  const cancelUrl = stringField(data, "cancel_url")
  const expiresAfter = data.expires_after
  return {
    requestId,
    status: stringField(data, "status") ?? "queued",
    ...(statusUrl ? { statusUrl } : {}),
    ...(cancelUrl ? { cancelUrl } : {}),
    ...(typeof expiresAfter === "number" && Number.isFinite(expiresAfter)
      ? { expiresAfter }
      : {}),
    ...(correlationId ? { correlationId } : {}),
  }
}

/** `GET /requests/{id}/status`: media at the top level. */
export function parseStatus(payload: unknown): HfResult {
  const data = asRecord(payload)
  return normalize(data, data)
}

/**
 * A webhook envelope `{ request_id, status, error, expires_at, payload }`.
 * Null when it is not the documented envelope (no request id or status), so
 * the handler can answer 400. Never trusted: the handler re-fetches the status.
 */
export function parseWebhookEnvelope(payload: unknown): HfResult | null {
  const data = asRecord(payload)
  const requestId = stringField(data, "request_id")?.trim()
  const status = stringField(data, "status")?.trim()
  if (!requestId || !status) return null
  return normalize(data, asRecord(data.payload))
}

function normalize(
  envelope: Record<string, unknown>,
  media: Record<string, unknown>
): HfResult {
  const status = stringField(envelope, "status")?.trim() ?? "unknown"
  const known = isKnownHfStatus(status) ? status : null
  const statusUrl = stringField(envelope, "status_url")
  const cancelUrl = stringField(envelope, "cancel_url")
  return {
    requestId: stringField(envelope, "request_id")?.trim() ?? "",
    status,
    known,
    terminal: known !== null && isHfTerminal(known),
    outputs: outputsOf(media),
    artifacts: artifactsOf(media),
    errors: Array.isArray(media.errors)
      ? media.errors
      : Array.isArray(envelope.errors)
        ? envelope.errors
        : [],
    error: errorText(envelope.error),
    expiresAt: dateOf(envelope.expires_at),
    mediaKeys: Object.keys(media)
      .filter((key) => /^[A-Za-z0-9_.-]{1,40}$/.test(key))
      .slice(0, 30),
    ...(statusUrl ? { statusUrl } : {}),
    ...(cancelUrl ? { cancelUrl } : {}),
  }
}

function outputsOf(media: Record<string, unknown>): HfOutput[] {
  const images = (Array.isArray(media.images) ? media.images : [])
    .map((item) => mediaOf(item, "image"))
    .filter((item): item is HfOutput => item !== null)
  // Ads Studio numbers its slots; keep the platform's order otherwise.
  if (images.some((image) => image.index !== undefined))
    images.sort(
      (a, b) =>
        (a.index ?? Number.MAX_SAFE_INTEGER) -
        (b.index ?? Number.MAX_SAFE_INTEGER)
    )
  const video = mediaOf(media.video, "video")
  const audios = [
    mediaOf(media.audio, "audio"),
    ...(Array.isArray(media.audios) ? media.audios : []).map((item) =>
      mediaOf(item, "audio")
    ),
  ].filter((item): item is HfOutput => item !== null)
  const seen = new Set<string>()
  return [...images, ...(video ? [video] : []), ...audios].filter((item) => {
    if (seen.has(item.url)) return false
    seen.add(item.url)
    return true
  })
}

function mediaOf(value: unknown, kind: HfOutputKind): HfOutput | null {
  const data = asRecord(value)
  const url = stringField(data, "url")?.trim()
  if (!url || !isHttpUrl(url)) return null
  const contentType = stringField(data, "content_type")?.trim().toLowerCase()
  const index = data.index
  return {
    kind,
    url,
    ...(contentType && /^[a-z]+\/[a-z0-9.+-]+$/.test(contentType)
      ? { contentType }
      : {}),
    ...(typeof index === "number" && Number.isInteger(index) && index >= 0
      ? { index }
      : {}),
  }
}

function artifactsOf(media: Record<string, unknown>): HfArtifact[] {
  return ARTIFACT_FIELDS.flatMap((field) =>
    media[field] === undefined || media[field] === null
      ? []
      : [{ field, value: media[field] }]
  )
}

function errorText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null
  const data = asRecord(value)
  const text = stringField(data, "detail") ?? stringField(data, "message")
  return text?.trim() || null
}

function dateOf(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}
