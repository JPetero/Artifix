import "server-only"

/**
 * Higgsfield errors (decision 3.12, docs/higgsfield-api.md §13–14). `detail`
 * arrives as a string, a FastAPI validation list or an object, and some 403s
 * carry a top-level `code`; all of it is parsed leniently. User messages are
 * neutral: a broken platform key or an empty account balance is our outage,
 * never the user's fault.
 */

export type HiggsfieldErrorKind =
  /** The API answered with a non-2xx status. */
  | "http"
  /** fetch() threw before a response arrived. */
  | "network"
  /** The per-attempt timeout fired. */
  | "timeout"
  /** A 2xx whose body is not the documented shape. */
  | "invalid_response"

export type HiggsfieldErrorInit = {
  kind: HiggsfieldErrorKind
  status?: number
  body?: unknown
  correlationId?: string
  retryAfterMs?: number
  /**
   * An earlier attempt of the same submit intent had an unclear outcome
   * (network error, timeout, 5xx, an unreadable 2xx), so this answer cannot
   * prove that no request exists (see isDefiniteRejection).
   */
  afterUnclear?: boolean
  /** Overrides the message read from the body. */
  message?: string
}

export class HiggsfieldError extends Error {
  readonly kind: HiggsfieldErrorKind
  /** The HTTP status, or 0 when no response arrived. */
  readonly status: number
  readonly body: unknown
  /** `code` at the top level (403 key errors) or under `detail` (429, 503). */
  readonly code?: string
  /** Higgsfield's `X-Correlation-ID`, for support requests. */
  readonly correlationId?: string
  /** From `Retry-After` (or `detail.retry_after_seconds`) on a 429. */
  readonly retryAfterMs?: number
  /** See HiggsfieldErrorInit.afterUnclear. */
  readonly afterUnclear: boolean

  constructor(init: HiggsfieldErrorInit) {
    const status = init.status ?? 0
    super(init.message ?? messageFromBody(status, init.body, init.kind))
    this.name = "HiggsfieldError"
    this.kind = init.kind
    this.status = status
    this.body = init.body ?? null
    const code = errorCode(init.body)
    if (code) this.code = code
    if (init.correlationId) this.correlationId = init.correlationId
    if (init.retryAfterMs !== undefined) this.retryAfterMs = init.retryAfterMs
    this.afterUnclear = init.afterUnclear === true
  }
}

/** Statuses a submit (and every idempotent call) retries with backoff (decision 3.4). */
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([500, 502, 503, 504])

/** The documented idempotency-mismatch detail (docs/higgsfield-api.md §15). */
const IDEMPOTENCY_MISMATCH =
  "Idempotency-Key was already used with different request parameters"

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status)
}

/** Network errors, timeouts and 500/502/503/504: the outcome is unknown, so retry. */
export function isTransient(error: unknown): boolean {
  if (!(error instanceof HiggsfieldError)) return true
  if (error.kind === "network" || error.kind === "timeout") return true
  return error.kind === "http" && isRetryableStatus(error.status)
}

/**
 * True when the API definitely did not create a generation, so the run may
 * be failed and refunded: a 3xx/4xx answer, and no earlier attempt of the
 * same intent was unclear (decision 13.26). On a clean history every
 * documented refusal (400, 401, 403, 404, 422, 423, and a 429, which
 * creates nothing) is final. After an unclear attempt (a timeout, a network
 * error, a 5xx), a later 401/403 can be a key or balance change, a 429 a
 * full queue, a 423 a block and a 400 a rejected input, while the first
 * attempt may still have created (and billed) the request. Never definite:
 * - 409: the platform is still working on something with this key;
 * - the 422 idempotency mismatch: the key was already used, so a request
 *   exists (an internal bug alert, never a refund).
 * Everything else (network, timeout, 5xx, a 2xx we could not read) is unclear.
 */
export function isDefiniteRejection(error: unknown): boolean {
  return (
    error instanceof HiggsfieldError &&
    error.kind === "http" &&
    error.status >= 300 &&
    error.status < 500 &&
    error.status !== 409 &&
    !error.afterUnclear &&
    !isIdempotencyMismatch(error)
  )
}

/** A 429: the account queue is full; nothing was created by this attempt. */
export function isRateLimited(error: unknown): error is HiggsfieldError {
  return (
    error instanceof HiggsfieldError &&
    error.kind === "http" &&
    error.status === 429
  )
}

/** A 422 for a reused key with different parameters: a bug on our side, never a new key. */
export function isIdempotencyMismatch(error: unknown): boolean {
  if (!(error instanceof HiggsfieldError) || error.status !== 422) return false
  const detail = asRecord(error.body).detail
  return typeof detail === "string" && detail.trim() === IDEMPOTENCY_MISMATCH
}

/** `code` from the body: top level (403 key errors) or under an object `detail`. */
export function errorCode(body: unknown): string | undefined {
  const top = stringField(asRecord(body), "code")
  if (top) return top
  return stringField(asRecord(asRecord(body).detail), "code")
}

/** Messages the studio shows for platform problems (decision 3.12). */
export const HF_USER_MESSAGES = {
  unavailable: "Generation is unavailable right now. Try again later.",
  modelUnavailable: "This model is not available right now. Try another model.",
  busy: "The generation service is busy right now. Try again in a moment.",
  invalid:
    "The generation service rejected this request. Check your settings and try again.",
  unreachable: "Could not reach the generation service. Try again in a moment.",
} as const

/** Key codes that page the operator (docs/higgsfield-api.md §2). */
const KEY_CODES: ReadonlySet<string> = new Set([
  "api_key_expired",
  "api_key_disabled",
])

/**
 * The plain-language message for a failed call. Validation lists become
 * readable field messages; anything about our key, balance or account
 * becomes a neutral "unavailable".
 */
export function userMessage(error: unknown): string {
  if (!(error instanceof HiggsfieldError)) return HF_USER_MESSAGES.unreachable
  if (error.kind !== "http") return HF_USER_MESSAGES.unreachable
  const { status } = error
  if (status === 401 || status === 403) return HF_USER_MESSAGES.unavailable
  if (status === 404 || status === 423) return HF_USER_MESSAGES.modelUnavailable
  if (status === 429) return HF_USER_MESSAGES.busy
  if (status === 503)
    return error.code === "admission_control_unavailable"
      ? HF_USER_MESSAGES.busy
      : HF_USER_MESSAGES.modelUnavailable
  if (isIdempotencyMismatch(error)) return HF_USER_MESSAGES.invalid
  if (status === 400 || status === 422) {
    const readable = readableDetail(error.body)
    return readable ? clip(readable, 300) : HF_USER_MESSAGES.invalid
  }
  if (status >= 500) return HF_USER_MESSAGES.unreachable
  return HF_USER_MESSAGES.invalid
}

/**
 * Logs an operator alert for problems only we can fix: broken credentials,
 * an empty balance, an idempotency mismatch, a blocked model. Logs ids and
 * codes only, never bodies.
 */
export function alertOperator(
  error: unknown,
  context: Record<string, string | number | undefined>
): void {
  if (!(error instanceof HiggsfieldError) || error.kind !== "http") return
  const reason =
    error.status === 401 || (error.code && KEY_CODES.has(error.code))
      ? "platform credentials rejected"
      : error.status === 403
        ? "platform account refused the request (balance or access)"
        : isIdempotencyMismatch(error)
          ? "idempotency key reused with a different body (bug)"
          : error.status === 423
            ? "model temporarily blocked"
            : null
  if (!reason) return
  console.error("[higgsfield][alert]", {
    reason,
    status: error.status,
    ...(error.code ? { code: error.code } : {}),
    ...(error.correlationId ? { correlationId: error.correlationId } : {}),
    ...context,
  })
}

/**
 * `detail` arrives as a string, a validation list or an object (decision
 * 3.12); each becomes one readable sentence.
 */
export function messageFromBody(
  status: number,
  body: unknown,
  kind: HiggsfieldErrorKind = "http"
): string {
  if (kind === "network") return "Could not reach the platform"
  if (kind === "timeout") return "The platform did not answer in time"
  if (kind === "invalid_response") return "Unexpected platform response"
  const readable = readableDetail(body)
  if (readable) return readable
  const code = errorCode(body)
  if (code) return `Platform request failed (${status}, ${code})`
  return `Platform request failed (${status})`
}

function readableDetail(body: unknown): string | undefined {
  const detail = asRecord(body).detail
  if (typeof detail === "string" && detail.trim()) return detail.trim()
  if (Array.isArray(detail)) {
    const items = detail.flatMap(validationMessage)
    if (items.length > 0) return items.slice(0, 5).join("; ")
  }
  const object = asRecord(detail)
  const message = stringField(object, "message") ?? stringField(object, "msg")
  if (message?.trim()) return message.trim()
  return undefined
}

/** FastAPI validation item `{ loc: [...], msg }` → "field: message". */
function validationMessage(item: unknown): string[] {
  if (typeof item === "string") return item.trim() ? [item.trim()] : []
  const data = asRecord(item)
  const message = stringField(data, "msg") ?? stringField(data, "message")
  if (!message?.trim()) return []
  const field = Array.isArray(data.loc)
    ? data.loc
        .filter(
          (part): part is string | number =>
            (typeof part === "string" && part !== "body") ||
            typeof part === "number"
        )
        .join(".")
    : ""
  return [field ? `${field}: ${message.trim()}` : message.trim()]
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function stringField(
  value: Record<string, unknown>,
  key: string
): string | undefined {
  const field = value[key]
  return typeof field === "string" ? field : undefined
}
