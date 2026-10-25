import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import { Webhook } from "standardwebhooks"

import { getEnv } from "@/lib/env"

import { isLoopbackHttpUrl, isMockPlatform } from "./config"

/**
 * Webhook helpers (decisions 3.7, 13.4).
 *
 * URL: `${HF_WEBHOOK_BASE_URL}/api/webhooks/higgsfield?gid={generationId}&t={token}`
 * where `token` is the hex HMAC-SHA256 of the generation id under
 * HF_WEBHOOK_SECRET. It is deterministic per generation, so a resubmit keeps
 * the same idempotency fingerprint (3.3). The token authorizes nothing at
 * Higgsfield; it only proves the delivery targets a URL we issued.
 *
 * Signature: Standard Webhooks (`webhook-id`, `webhook-timestamp`,
 * `webhook-signature`, 5-minute tolerance) with HF_WEBHOOK_SIGNING_SECRET
 * (`whsec_…`) once the owner reveals it (3.8). Until then deliveries are
 * unsigned and the token plus the mandatory status re-fetch protect us.
 */

export const WEBHOOK_PATH = "/api/webhooks/higgsfield"

const TOKEN = /^[0-9a-f]{64}$/
let warnedLoopback = false

/** The hex HMAC-SHA256 of `generationId` under `secret`. */
export function webhookToken(generationId: string, secret: string): string {
  return createHmac("sha256", secret).update(generationId).digest("hex")
}

/**
 * The webhook URL for a generation, or undefined when webhooks are off
 * (HF_WEBHOOK_SECRET or HF_WEBHOOK_BASE_URL empty: reconcile-only, brief
 * §11). A plain-http loopback base (development only) is used with the
 * loopback mock only: the real API rejects non-https webhook URLs at submit.
 */
export function webhookUrlFor(generationId: string): string | undefined {
  const { HF_WEBHOOK_SECRET: secret, HF_WEBHOOK_BASE_URL: base } = getEnv()
  if (!secret || !base) return undefined
  if (isLoopbackHttpUrl(base) && !isMockPlatform()) {
    if (!warnedLoopback) {
      warnedLoopback = true
      console.warn(
        "[higgsfield] HF_WEBHOOK_BASE_URL is a local http URL, which Higgsfield rejects; submitting without webhooks (the reconciler finishes runs)."
      )
    }
    return undefined
  }
  const url = new URL(`${base}${WEBHOOK_PATH}`)
  url.searchParams.set("gid", generationId)
  url.searchParams.set("t", webhookToken(generationId, secret))
  return url.toString()
}

/** Constant-time check of a delivery's `gid` and `t`. False when webhooks are not configured. */
export function verifyWebhookToken(gid: unknown, token: unknown): boolean {
  const secret = getEnv().HF_WEBHOOK_SECRET
  if (!secret || typeof gid !== "string" || typeof token !== "string")
    return false
  if (!gid || gid.length > 200 || !TOKEN.test(token)) return false
  const expected = Buffer.from(webhookToken(gid, secret), "hex")
  const given = Buffer.from(token, "hex")
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export type SignatureCheck =
  | { ok: true; signed: boolean; webhookId?: string }
  | { ok: false; reason: "unsigned" | "invalid" }

type HeaderSource = Headers | Record<string, string | undefined>

/**
 * Verifies the Standard Webhooks signature over the raw body when
 * HF_WEBHOOK_SIGNING_SECRET is set; unsigned or invalid deliveries fail.
 * Without the secret every delivery passes as `signed: false`.
 */
export function verifyWebhookSignature(
  rawBody: string,
  headers: HeaderSource
): SignatureCheck {
  const secret = getEnv().HF_WEBHOOK_SIGNING_SECRET
  if (!secret) {
    const webhookId = header(headers, "webhook-id")
    return { ok: true, signed: false, ...(webhookId ? { webhookId } : {}) }
  }
  return verifyStandardWebhook(secret, rawBody, headers)
}

/** The Standard Webhooks check itself, for a given `whsec_` secret. */
export function verifyStandardWebhook(
  secret: string,
  rawBody: string,
  headers: HeaderSource
): SignatureCheck {
  const id = header(headers, "webhook-id")
  const timestamp = header(headers, "webhook-timestamp")
  const signature = header(headers, "webhook-signature")
  if (!id || !timestamp || !signature) return { ok: false, reason: "unsigned" }
  try {
    new Webhook(secret).verify(
      rawBody,
      {
        "webhook-id": id,
        "webhook-timestamp": timestamp,
        "webhook-signature": signature,
      },
      { jsonParse: false }
    )
    return { ok: true, signed: true, webhookId: id }
  } catch {
    return { ok: false, reason: "invalid" }
  }
}

function header(headers: HeaderSource, name: string): string | undefined {
  const value =
    headers instanceof Headers
      ? headers.get(name)
      : (headers[name] ??
        Object.entries(headers).find(
          ([key]) => key.toLowerCase() === name
        )?.[1])
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}
