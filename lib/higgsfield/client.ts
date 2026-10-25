import "server-only"

import {
  parseUploadTicket,
  requireUploadContentType,
  type UploadTicket,
} from "@/generation/upload-contract"

import { getHiggsfieldConfig } from "./config"
import {
  asRecord,
  HiggsfieldError,
  isRetryableStatus,
  isTransient,
  stringField,
} from "./errors"
import { parseStatus, parseSubmitReceipt } from "./parse"
import type {
  HfCancelOutcome,
  HfDeleteOutcome,
  HfResult,
  HfSubmitReceipt,
} from "./types"

/**
 * A thin fetch client for the Higgsfield REST API (decision 3.1). It never
 * logs bodies, prompts, media or signed URLs (decision 8.4): one line per
 * HTTP attempt with the method, path (no query string: `hf_webhook` carries
 * our URL token), status, request id, `X-Correlation-ID`, attempt and timing.
 * The key is only ever sent to HF_API_BASE_URL: a stored `status_url` or
 * `cancel_url` is reduced to its request id, and the call goes to
 * `{HF_API_BASE_URL}/requests/{id}/…`, so a receipt naming another host can
 * never receive the key.
 *
 * Retries (decision 3.4, docs/higgsfield-api.md §14):
 * - submit: network errors, timeouts and 500/502/503/504 with 1 s / 2 s /
 *   4 s backoff plus jitter, at most 4 attempts within 60 s, always with the
 *   same Idempotency-Key and the same bytes. A 429 waits `Retry-After` (at
 *   least 1 s, at most MAX_RATE_LIMIT_WAITS times), then resends with the
 *   same key, within the same deadline. 400, 401, 403, 404, 409, 422 and 423
 *   are never retried. Once an attempt was unclear, every later 3xx/4xx is
 *   thrown with `afterUnclear` (decision 13.26): it no longer proves that no
 *   request exists.
 * - status, cancel, delete: network errors and 5xx, up to 3 attempts.
 * - estimate, upload URL, lookups: network errors and 5xx, up to 2 attempts.
 */

export type HiggsfieldClientOptions = {
  /** The full header value, `Key key_id:key_secret` (see config.ts). */
  authorization: string
  baseUrl: string
  fetch?: typeof fetch
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => number
}

export type SubmitOptions = {
  /** Sent as `Idempotency-Key`: the generation id (decision 3.3). */
  idempotencyKey: string
  /** Appended as `?hf_webhook=` (part of the idempotency fingerprint). */
  webhookUrl?: string
  /** Sent as `Hf-Expires-After` (part of the fingerprint). */
  expiresAfter?: number
  /** Total retry budget; 60 s by default. */
  deadlineMs?: number
  /** Attempts for network errors and 5xx; 4 by default. */
  maxAttempts?: number
  /** Per-attempt timeout; 30 s by default. */
  attemptTimeoutMs?: number
  /**
   * An earlier submit of this intent (another call) had an unclear outcome:
   * the reconciler's resubmits. Every refusal is then thrown with
   * `afterUnclear`, so none counts as a definite rejection.
   */
  afterUnclear?: boolean
}

export type CallOptions = {
  attempts?: number
  timeoutMs?: number
}

export type HiggsfieldEstimate = { usd: number; raw: string }

const MODEL_PATH = /^[a-z0-9][a-z0-9._/-]*$/i
const LOOKUP_PATH = /^\/[a-z0-9][a-z0-9._/-]*$/i
const REQUEST_ID = /^[A-Za-z0-9._-]{1,200}$/
/** docs/higgsfield-api.md §15: 1 to 255 visible ASCII characters. */
const IDEMPOTENCY_KEY = /^[\x21-\x7E]{1,255}$/
/** What config.ts builds: `Key key_id:key_secret`. */
const AUTHORIZATION = /^Key [\x21-\x7E]+$/
const UPLOAD_PATH = "/files/generate-upload-url"

const SUBMIT_BACKOFF_MS = [1000, 2000, 4000] as const
const CALL_BACKOFF_MS = [500, 1000, 2000] as const
/** When a 429 carries no Retry-After. */
const DEFAULT_RETRY_AFTER_MS = 5000
/** A Retry-After of 0 (or a past date) still waits this long: never a tight loop. */
const MIN_RETRY_AFTER_MS = 1000
/** The longest Retry-After we report (the reconciler persists it as nextAttemptAt). */
const MAX_RETRY_AFTER_MS = 10 * 60_000
/** 429 waits inside one submit call, on top of the deadline. */
const MAX_RATE_LIMIT_WAITS = 5
const DEFAULT_TIMEOUT_MS = 30_000

type RawResponse = {
  status: number
  ok: boolean
  payload: unknown
  correlationId?: string
  retryAfterMs?: number
}

type RequestInit = {
  body?: string
  headers?: Record<string, string>
  timeoutMs: number
  /** The path to log: never the query string. */
  logPath: string
  attempt: number
}

export function isModelPath(path: string): boolean {
  return MODEL_PATH.test(path) && !path.includes("..") && !path.includes("//")
}

export function createHiggsfieldClient(options: HiggsfieldClientOptions) {
  const baseUrl = new URL(options.baseUrl).href.replace(/\/+$/, "")
  const fetchImpl = options.fetch ?? fetch
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const random = options.random ?? Math.random
  const now = options.now ?? Date.now
  if (!AUTHORIZATION.test(options.authorization))
    throw new Error("Invalid platform authorization header")
  const auth = options.authorization

  async function request(
    method: "GET" | "POST" | "DELETE",
    path: string,
    init: RequestInit
  ): Promise<RawResponse> {
    const started = now()
    let response: Response
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: auth,
          Accept: "application/json",
          ...init.headers,
        },
        ...(init.body !== undefined ? { body: init.body } : {}),
        redirect: "manual",
        signal: AbortSignal.timeout(init.timeoutMs),
      })
    } catch (caught) {
      const timeout =
        caught instanceof Error &&
        (caught.name === "TimeoutError" || caught.name === "AbortError")
      console.info("[higgsfield]", {
        method,
        path: init.logPath,
        status: timeout ? "timeout" : "network_error",
        attempt: init.attempt,
        durationMs: now() - started,
      })
      throw new HiggsfieldError({ kind: timeout ? "timeout" : "network" })
    }

    const payload = await readJson(response)
    const correlationId = response.headers.get("x-correlation-id") ?? undefined
    const requestId = stringField(asRecord(payload), "request_id")
    console.info("[higgsfield]", {
      method,
      path: init.logPath,
      status: response.status,
      ...(requestId ? { requestId } : {}),
      ...(correlationId ? { correlationId } : {}),
      attempt: init.attempt,
      durationMs: now() - started,
    })
    const retryAfterMs =
      response.status === 429
        ? retryAfter(response.headers.get("retry-after"), payload)
        : undefined
    return {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      payload,
      ...(correlationId ? { correlationId } : {}),
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    }
  }

  function httpError(
    response: RawResponse,
    afterUnclear = false
  ): HiggsfieldError {
    return new HiggsfieldError({
      kind: "http",
      status: response.status,
      body: response.payload,
      ...(response.correlationId
        ? { correlationId: response.correlationId }
        : {}),
      ...(response.retryAfterMs !== undefined
        ? { retryAfterMs: response.retryAfterMs }
        : {}),
      ...(afterUnclear ? { afterUnclear: true } : {}),
    })
  }

  function jittered(base: number): number {
    // 0.5× to 1.5× the base delay.
    return Math.round(base * (0.5 + random()))
  }

  /** Retries network errors and 5xx (idempotent calls only). */
  async function withRetries<T>(
    attempts: number,
    call: (attempt: number) => Promise<T>
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await call(attempt)
      } catch (caught) {
        if (attempt >= attempts || !isTransient(caught)) throw caught
        await sleep(
          jittered(
            CALL_BACKOFF_MS[Math.min(attempt, CALL_BACKOFF_MS.length) - 1]!
          )
        )
      }
    }
  }

  /** A request path on our base URL, from a request id or a receipt URL. */
  function requestPath(ref: string, action: "status" | "cancel" | null) {
    const id = requestIdOf(ref, action)
    if (!id || !REQUEST_ID.test(id))
      throw new HiggsfieldError({
        kind: "http",
        status: 400,
        body: { detail: "Invalid request id" },
      })
    return {
      id,
      path: `/requests/${encodeURIComponent(id)}${action ? `/${action}` : ""}`,
    }
  }

  function requestIdOf(
    ref: string,
    action: "status" | "cancel" | null
  ): string | null {
    const value = ref.trim()
    if (!/^https?:\/\//i.test(value)) return value
    try {
      const url = new URL(value)
      const parts = url.pathname.split("/").filter(Boolean)
      const at = parts.lastIndexOf("requests")
      if (at < 0) return null
      const id = parts[at + 1]
      const tail = parts.slice(at + 2).join("/")
      if (!id || tail !== (action ?? "")) return null
      return decodeURIComponent(id)
    } catch {
      return null
    }
  }

  return {
    /**
     * POST /{model-path}. `body` may be the exact serialized JSON persisted
     * with the generation (decision 3.3), so every retry is byte-identical.
     */
    async submit(
      path: string,
      body: string | Record<string, unknown>,
      submitOptions: SubmitOptions
    ): Promise<HfSubmitReceipt> {
      const invalid = (detail: string) =>
        new HiggsfieldError({ kind: "http", status: 400, body: { detail } })
      if (!isModelPath(path)) throw invalid("Invalid model path")
      const key = submitOptions.idempotencyKey
      if (!IDEMPOTENCY_KEY.test(key)) throw invalid("Invalid idempotency key")
      const expiresAfter = submitOptions.expiresAfter
      if (
        expiresAfter !== undefined &&
        (!Number.isSafeInteger(expiresAfter) || expiresAfter < 3600)
      )
        throw invalid("Invalid Hf-Expires-After")
      const webhook = submitOptions.webhookUrl
      if (webhook !== undefined && !/^https?:\/\/[^\s]+$/i.test(webhook))
        throw invalid("Invalid webhook URL")

      const serialized = typeof body === "string" ? body : JSON.stringify(body)
      const query = webhook ? `?hf_webhook=${encodeURIComponent(webhook)}` : ""
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Idempotency-Key": key,
        ...(expiresAfter !== undefined
          ? { "Hf-Expires-After": String(expiresAfter) }
          : {}),
      }
      const deadline = now() + (submitOptions.deadlineMs ?? 60_000)
      const maxAttempts = submitOptions.maxAttempts ?? 4
      const attemptTimeout =
        submitOptions.attemptTimeoutMs ?? DEFAULT_TIMEOUT_MS
      let failures = 0
      let rateLimitWaits = 0
      // Once an attempt's outcome is unknown, the request may exist, so no
      // later refusal of this intent can prove otherwise (decision 13.26).
      let unclear = submitOptions.afterUnclear === true

      for (let attempt = 1; ; attempt++) {
        const remaining = deadline - now()
        let response: RawResponse
        try {
          response = await request("POST", `/${path}${query}`, {
            body: serialized,
            headers,
            timeoutMs: Math.max(1000, Math.min(attemptTimeout, remaining)),
            logPath: `/${path}`,
            attempt,
          })
        } catch (caught) {
          unclear = true
          failures++
          const wait = jittered(
            SUBMIT_BACKOFF_MS[Math.min(failures, SUBMIT_BACKOFF_MS.length) - 1]!
          )
          if (failures >= maxAttempts || now() + wait >= deadline) throw caught
          await sleep(wait)
          continue
        }
        if (response.ok)
          return parseSubmitReceipt(response.payload, response.correlationId)
        const error = httpError(response, unclear)
        if (response.status === 429) {
          // Nothing was created or charged by this attempt; resend the same
          // intent after Retry-After, but never in a tight loop.
          const wait = Math.max(
            MIN_RETRY_AFTER_MS,
            response.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS
          )
          rateLimitWaits++
          if (rateLimitWaits > MAX_RATE_LIMIT_WAITS || now() + wait >= deadline)
            throw error
          await sleep(wait)
          continue
        }
        if (!isRetryableStatus(response.status)) throw error
        unclear = true
        failures++
        const wait = jittered(
          SUBMIT_BACKOFF_MS[Math.min(failures, SUBMIT_BACKOFF_MS.length) - 1]!
        )
        if (failures >= maxAttempts || now() + wait >= deadline) throw error
        await sleep(wait)
      }
    },

    /** GET /requests/{id}/status (or the receipt's same-origin `status_url`). */
    async status(
      ref: string,
      callOptions: CallOptions = {}
    ): Promise<HfResult> {
      const { id, path } = requestPath(ref, "status")
      return withRetries(callOptions.attempts ?? 3, async (attempt) => {
        const response = await request("GET", path, {
          timeoutMs: callOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          logPath: path,
          attempt,
        })
        if (!response.ok) throw httpError(response)
        const result = parseStatus(response.payload)
        return result.requestId ? result : { ...result, requestId: id }
      })
    },

    /**
     * POST the cancel URL with no body. 202: canceled (and refunded by
     * Higgsfield). 400: processing already started; the run keeps going.
     */
    async cancel(
      ref: string,
      callOptions: CallOptions = {}
    ): Promise<HfCancelOutcome> {
      const { path } = requestPath(ref, "cancel")
      return withRetries(callOptions.attempts ?? 3, async (attempt) => {
        const response = await request("POST", path, {
          timeoutMs: callOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          logPath: path,
          attempt,
        })
        if (response.ok) return "canceled"
        if (response.status === 400) return "already_started"
        throw httpError(response)
      })
    },

    /**
     * DELETE /requests/{id} (decision 8.8). Idempotent: 404 counts as done;
     * 409 means it is still queued or running.
     */
    async deleteRequest(
      requestId: string,
      callOptions: CallOptions = {}
    ): Promise<HfDeleteOutcome> {
      const { path } = requestPath(requestId, null)
      return withRetries(callOptions.attempts ?? 3, async (attempt) => {
        const response = await request("DELETE", path, {
          timeoutMs: callOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          logPath: path,
          attempt,
        })
        if (response.ok) return "deleted"
        if (response.status === 404) return "not_found"
        if (response.status === 409) return "running"
        throw httpError(response)
      })
    },

    /** POST /estimate/{model-path} with the submit body: `{ "usd": "0.094" }`. */
    async estimate(
      path: string,
      body: string | Record<string, unknown>,
      callOptions: CallOptions = {}
    ): Promise<HiggsfieldEstimate> {
      if (!isModelPath(path))
        throw new HiggsfieldError({
          kind: "http",
          status: 400,
          body: { detail: "Invalid model path" },
        })
      const serialized = typeof body === "string" ? body : JSON.stringify(body)
      return withRetries(callOptions.attempts ?? 2, async (attempt) => {
        const response = await request("POST", `/estimate/${path}`, {
          body: serialized,
          headers: { "Content-Type": "application/json" },
          timeoutMs: callOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          logPath: `/estimate/${path}`,
          attempt,
        })
        if (!response.ok) throw httpError(response)
        const raw = asRecord(response.payload).usd
        const text = typeof raw === "number" ? String(raw) : raw
        if (typeof text !== "string" || !/^\d+(\.\d+)?$/.test(text.trim()))
          throw new HiggsfieldError({ kind: "invalid_response", status: 200 })
        return { usd: Number(text.trim()), raw: text.trim() }
      })
    },

    /** POST /files/generate-upload-url (the server-side fallback, decision 13.19). */
    async createUpload(contentType: unknown): Promise<UploadTicket> {
      const type = requireUploadContentType(contentType)
      return withRetries(2, async (attempt) => {
        const response = await request("POST", UPLOAD_PATH, {
          body: JSON.stringify({ content_type: type }),
          headers: { "Content-Type": "application/json" },
          timeoutMs: DEFAULT_TIMEOUT_MS,
          logPath: UPLOAD_PATH,
          attempt,
        })
        if (!response.ok) throw httpError(response)
        return parseUploadTicket(response.payload, type)
      })
    },

    /**
     * A documented supporting GET endpoint (decision 3.14), such as a model's
     * preset list. Only paths from generation/lookups.ts reach this.
     */
    async lookup(
      path: string,
      query?: Readonly<Record<string, string | number>>
    ): Promise<unknown> {
      if (!LOOKUP_PATH.test(path) || path.includes(".."))
        throw new HiggsfieldError({
          kind: "http",
          status: 400,
          body: { detail: "Invalid lookup path" },
        })
      const search = query
        ? new URLSearchParams(
            Object.entries(query).map(([key, value]) => [key, String(value)])
          ).toString()
        : ""
      return withRetries(2, async (attempt) => {
        const response = await request(
          "GET",
          search ? `${path}?${search}` : path,
          { timeoutMs: DEFAULT_TIMEOUT_MS, logPath: path, attempt }
        )
        if (!response.ok) throw httpError(response)
        return response.payload
      })
    },
  }
}

export type HiggsfieldClient = ReturnType<typeof createHiggsfieldClient>

/** A client for the env's platform key. Throws a ConfigError when it is unset. */
export function higgsfield(): HiggsfieldClient {
  return createHiggsfieldClient(getHiggsfieldConfig())
}

/**
 * `Retry-After` in ms: delta seconds or an HTTP date, else the body's
 * `detail.retry_after_seconds`, else 5 s. At least 1 s (a 0 or a past date
 * must not cause a tight loop), at most 10 minutes.
 */
function retryAfter(header: string | null, payload: unknown): number {
  const seconds = header?.trim()
  let ms: number | undefined
  if (seconds && /^\d+$/.test(seconds)) ms = Number(seconds) * 1000
  else if (seconds) {
    const at = Date.parse(seconds)
    // An HTTP date is wall-clock time.
    if (!Number.isNaN(at)) ms = Math.max(0, at - Date.now())
  }
  if (ms === undefined) {
    const fromBody = asRecord(asRecord(payload).detail).retry_after_seconds
    if (typeof fromBody === "number" && Number.isFinite(fromBody))
      ms = Math.max(0, fromBody) * 1000
  }
  return Math.min(
    Math.max(ms ?? DEFAULT_RETRY_AFTER_MS, MIN_RETRY_AFTER_MS),
    MAX_RETRY_AFTER_MS
  )
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}
