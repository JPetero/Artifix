import "server-only"

import type { ProviderId } from "@/generation/catalog/platforms"

/**
 * One HTTP call to a provider, with the bounds every adapter shares
 * (decision 13.33):
 *
 * - a per-attempt timeout and an overall deadline;
 * - network errors before an answer, 429 and 500/502/503/504 retried once
 *   (a 429 after its Retry-After, at most 10 s); a timeout is never
 *   retried, because the provider may still be generating (and billing)
 *   the first attempt;
 * - every other non-2xx thrown as a ProviderError with the provider's
 *   documented error code, never its body in a message.
 *
 * Keys travel only in the headers the adapter passes; URLs and bodies are
 * never logged.
 */

export type ProviderErrorKind =
  /** The API answered with a non-2xx status. */
  | "http"
  /** fetch() threw before an answer arrived. */
  | "network"
  /** The per-attempt timeout or the deadline fired. */
  | "timeout"
  /** A 2xx we could not read. */
  | "invalid_response"
  /** A reference we could not prepare: nothing was sent. */
  | "input"

export class ProviderError extends Error {
  readonly provider: ProviderId
  readonly kind: ProviderErrorKind
  /** The HTTP status, or 0 when no answer arrived. */
  readonly status: number
  /** The provider's documented error code, when it sent one. */
  readonly code?: string
  /** The provider's own message, kept for 400/422 validation answers. */
  readonly detail?: string

  constructor(init: {
    provider: ProviderId
    kind: ProviderErrorKind
    status?: number
    code?: string
    detail?: string
  }) {
    const status = init.status ?? 0
    super(
      init.kind === "http"
        ? `${init.provider} answered ${status}${init.code ? ` (${init.code})` : ""}`
        : `${init.provider} call failed (${init.kind})`
    )
    this.name = "ProviderError"
    this.provider = init.provider
    this.kind = init.kind
    this.status = status
    if (init.code) this.code = init.code
    if (init.detail) this.detail = init.detail
  }
}

/** Plain-language messages for provider problems (the HF ones, decision 3.12). */
export const PROVIDER_MESSAGES = {
  unavailable: "Generation is unavailable right now. Try again later.",
  busy: "The generation service is busy right now. Try again in a moment.",
  invalid:
    "The generation service rejected this request. Check your settings and try again.",
  unreachable: "Could not reach the generation service. Try again in a moment.",
} as const

/**
 * The tile's message for a failed call. Our key, balance or account is our
 * outage, never the user's fault; a validation answer keeps the provider's
 * own sentence (it names a parameter, never a secret).
 */
export function providerUserMessage(error: unknown): string {
  if (error instanceof ProviderError && error.kind === "input")
    return error.detail ?? PROVIDER_MESSAGES.invalid
  if (!(error instanceof ProviderError) || error.kind !== "http")
    return PROVIDER_MESSAGES.unreachable
  const { status } = error
  if (status === 401 || status === 402 || status === 403)
    return PROVIDER_MESSAGES.unavailable
  if (status === 429) return PROVIDER_MESSAGES.busy
  if (status === 400 || status === 422)
    return error.detail ? clip(error.detail, 300) : PROVIDER_MESSAGES.invalid
  if (status >= 500) return PROVIDER_MESSAGES.unreachable
  return PROVIDER_MESSAGES.invalid
}

/** A 3xx/4xx answer: the provider made nothing for this call. */
export function isProviderRefusal(error: unknown): boolean {
  if (!(error instanceof ProviderError)) return false
  if (error.kind === "input") return true
  return error.kind === "http" && error.status >= 300 && error.status < 500
}

/** Problems only we can fix (key, balance, access): logged for the operator. */
export function alertProviderOperator(
  error: unknown,
  context: Record<string, string | number | undefined>
): void {
  if (!(error instanceof ProviderError)) return
  const reason =
    error.kind !== "http"
      ? null
      : error.status === 401
        ? "provider key rejected"
        : error.status === 402
          ? "provider account has no credit"
          : error.status === 403
            ? "provider account refused the request (access or verification)"
            : null
  if (!reason) return
  console.error("[providers][alert]", {
    provider: error.provider,
    reason,
    status: error.status,
    ...(error.code ? { code: error.code } : {}),
    ...context,
  })
}

export type ProviderRequest = {
  provider: ProviderId
  method: "GET" | "POST"
  url: string
  headers: Record<string, string>
  body?: string
  /** Per attempt; 120 s by default. */
  timeoutMs?: number
  /** Overall budget across attempts. */
  deadlineMs?: number
  /** Reads the provider's error code and message from an error body. */
  errorOf: (payload: unknown) => { code?: string; message?: string }
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export type ProviderResponse = {
  status: number
  contentType: string
  bytes: Uint8Array
}

const RETRYABLE = new Set([429, 500, 502, 503, 504])
const DEFAULT_TIMEOUT_MS = 120_000
const MAX_RETRY_AFTER_MS = 10_000
const ATTEMPTS = 2

export async function providerFetch(
  request: ProviderRequest
): Promise<ProviderResponse> {
  const started = Date.now()
  const deadline = started + (request.deadlineMs ?? 4 * 60_000)
  const sleep =
    request.sleep ??
    ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
  const fetchImpl = request.fetch ?? fetch
  let last: ProviderError | undefined
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const remaining = deadline - Date.now()
    if (remaining <= 1000) break
    const timeoutMs = Math.min(
      request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      remaining
    )
    let response: Response
    try {
      response = await fetchImpl(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body !== undefined ? { body: request.body } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (caught) {
      const timedOut =
        caught instanceof Error &&
        (caught.name === "TimeoutError" || caught.name === "AbortError")
      // A timeout may still be generating at the provider: never resent.
      if (timedOut)
        throw new ProviderError({ provider: request.provider, kind: "timeout" })
      last = new ProviderError({ provider: request.provider, kind: "network" })
      if (attempt < ATTEMPTS) await sleep(500)
      continue
    }
    const contentType =
      response.headers
        .get("content-type")
        ?.split(";")[0]
        ?.trim()
        .toLowerCase() ?? ""
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await response.arrayBuffer())
    } catch {
      throw new ProviderError({
        provider: request.provider,
        kind: response.ok ? "invalid_response" : "network",
        status: response.status,
      })
    }
    if (response.ok) return { status: response.status, contentType, bytes }
    const parsed = request.errorOf(parseJson(bytes))
    last = new ProviderError({
      provider: request.provider,
      kind: "http",
      status: response.status,
      ...(parsed.code ? { code: parsed.code.slice(0, 80) } : {}),
      ...(parsed.message ? { detail: parsed.message } : {}),
    })
    if (!RETRYABLE.has(response.status) || attempt >= ATTEMPTS) throw last
    const wait =
      response.status === 429
        ? retryAfterMs(response.headers.get("retry-after"))
        : 1000
    if (Date.now() + wait >= deadline) throw last
    await sleep(wait)
  }
  throw (
    last ?? new ProviderError({ provider: request.provider, kind: "timeout" })
  )
}

/** The body as JSON, or null when it is not JSON. */
export function parseJson(bytes: Uint8Array): unknown {
  if (bytes.byteLength === 0) return null
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch {
    return null
  }
}

function retryAfterMs(header: string | null): number {
  const value = header?.trim()
  const seconds = value && /^\d+$/.test(value) ? Number(value) : 2
  return Math.min(Math.max(seconds * 1000, 500), MAX_RETRY_AFTER_MS)
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

/** Base64 (standard alphabet) to bytes; null when it is not base64. */
export function decodeBase64(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || !value) return null
  const clean = value.replace(/\s+/g, "")
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null
  const bytes = Buffer.from(clean, "base64")
  return bytes.byteLength > 0 ? new Uint8Array(bytes) : null
}

export function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64")
}
