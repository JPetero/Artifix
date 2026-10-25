/**
 * Webhook signing and delivery for the mock Higgsfield API.
 *
 * Signing follows Standard Webhooks as documented at
 * https://docs.higgsfield.ai/docs/how-to/webhooks#verify-signatures:
 *   key       = base64decode(secret without "whsec_")
 *   signature = base64(HMAC-SHA256(key, `${webhook-id}.${webhook-timestamp}.${rawBody}`))
 *   headers   = webhook-id (stable across retries), webhook-timestamp (Unix
 *               seconds at signing), webhook-signature ("v1,<sig>", one entry
 *               per secret, space-separated, e.g. during a rotation).
 * Delivery: POST JSON, 10 s timeout, retry network errors and 5xx with
 * backoff, never retry 4xx (https://docs.higgsfield.ai/docs/how-to/webhooks#delivery-and-retries).
 */
import { createHmac, randomBytes } from "node:crypto"

/** The fixed test secret the mock signs with unless configured otherwise. */
export const DEFAULT_WEBHOOK_SECRET =
  "whsec_WeDloINqgnSvoaDwuWWH+3ZErC/5kRi4fjn/NptjLnM="

/** Parses a "whsec_..." secret into its HMAC key; throws on a malformed one. */
export function secretKey(secret) {
  if (typeof secret !== "string" || !secret.startsWith("whsec_"))
    throw new Error('webhook secret must start with "whsec_"')
  const base64 = secret.slice("whsec_".length)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0)
    throw new Error("webhook secret must be whsec_ followed by base64")
  return Buffer.from(base64, "base64")
}

/** `v1,<base64>` entries (space-separated) for every key. */
export function sign(keys, id, timestamp, rawBody) {
  return keys
    .map(
      (key) =>
        `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest("base64")}`
    )
    .join(" ")
}

export function newWebhookId() {
  return `msg_${randomBytes(16).toString("hex")}`
}

/** setTimeout as a promise that also resolves early when `signal` aborts. */
export const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true }
    )
  })

/** Origin + path only: webhook URLs can carry tokens in their query. */
export function redactUrl(url) {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return "(invalid url)"
  }
}

/**
 * Delivers one event (fixed `id` and raw body) with retries. Each attempt is
 * re-signed with the current time. `shouldStop()` ends delivery early (the
 * request was deleted or the server is closing). Returns the attempt log.
 */
export async function deliver({
  url,
  id,
  rawBody,
  keys,
  backoffMs,
  timeoutMs = 10_000,
  signal,
  shouldStop = () => false,
  onAttempt = () => {},
}) {
  const attempts = []
  for (let attempt = 1; attempt <= backoffMs.length + 1; attempt++) {
    if (attempt > 1) await sleep(backoffMs[attempt - 2], signal)
    if (signal?.aborted || shouldStop()) break
    const timestamp = Math.floor(Date.now() / 1000)
    const headers = {
      "content-type": "application/json",
      "user-agent": "mock-higgsfield-webhooks/1.0",
      "webhook-id": id,
      "webhook-timestamp": String(timestamp),
    }
    if (keys.length)
      headers["webhook-signature"] = sign(keys, id, timestamp, rawBody)
    let status
    let error
    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: rawBody,
        redirect: "manual",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
          : AbortSignal.timeout(timeoutMs),
      })
      status = response.status
      await response.body?.cancel().catch(() => {})
    } catch (caught) {
      error = caught?.name === "TimeoutError" ? "timeout" : "network error"
    }
    const entry = {
      attempt,
      at: new Date().toISOString(),
      ...(status ? { status } : { error }),
    }
    attempts.push(entry)
    onAttempt(entry)
    if (status && status >= 200 && status < 300) break
    if (status && status >= 300 && status < 500) break // 3xx/4xx: permanent, not retried
  }
  return attempts
}
