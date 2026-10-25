import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import { getEnv } from "@/lib/env"

import {
  PAID_PLAN_IDS,
  TOPUP_PACK_IDS,
  type BillingInterval,
  type PaidPlanId,
  type TopupPackId,
} from "./plans"

/**
 * The Paddle Billing boundary (decision 13.39, replacing Stripe from 13.28).
 * Server-only: the API key never leaves the server. Requests go to
 * https://api.paddle.com or https://sandbox-api.paddle.com (PADDLE_ENV) with
 * `Authorization: Bearer <PADDLE_API_KEY>`; responses wrap the entity in
 * `data`, errors in `error` ({ type, code, detail }). Without a key every
 * billing action answers "Billing isn't configured" instead of crashing.
 */

export class BillingNotConfiguredError extends Error {
  constructor(what = "PADDLE_API_KEY") {
    super(`Billing is not configured (${what} is unset).`)
    this.name = "BillingNotConfiguredError"
  }
}

/** A Paddle API error: the HTTP status and Paddle's error code, never the detail text. */
export class PaddleApiError extends Error {
  readonly status: number
  readonly code: string | undefined
  constructor(status: number, code: string | undefined) {
    super(`Paddle API error ${status}${code ? ` (${code})` : ""}`)
    this.name = "PaddleApiError"
    this.status = status
    this.code = code
  }
}

export type PaddleEnvironment = "sandbox" | "production"

export const PADDLE_API_BASE: Record<PaddleEnvironment, string> = {
  sandbox: "https://sandbox-api.paddle.com",
  production: "https://api.paddle.com",
}

export function paddleEnvironment(): PaddleEnvironment {
  return getEnv().PADDLE_ENV
}

/**
 * The API key, checked against PADDLE_ENV: Paddle answers `forbidden` to a
 * sandbox key on the live API (and the reverse), so a mismatch is reported
 * as "not configured" with an alert instead.
 */
function apiKey(): string {
  const key = getEnv().PADDLE_API_KEY
  if (!key) throw new BillingNotConfiguredError()
  const live = key.startsWith("pdl_live_")
  if (live !== (paddleEnvironment() === "production")) {
    console.error("[billing][alert] PADDLE_API_KEY does not match PADDLE_ENV")
    throw new BillingNotConfiguredError("a PADDLE_API_KEY for PADDLE_ENV")
  }
  return key
}

/** True when checkout and the portal can run (API key and client token set). */
export function isPaddleConfigured(): boolean {
  const env = getEnv()
  return Boolean(env.PADDLE_API_KEY && env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN)
}

/** Paddle.js settings for the browser: the client-side token and environment. */
export function paddleClientConfig(): {
  token: string
  environment: PaddleEnvironment
} {
  const token = getEnv().NEXT_PUBLIC_PADDLE_CLIENT_TOKEN
  if (!token)
    throw new BillingNotConfiguredError("NEXT_PUBLIC_PADDLE_CLIENT_TOKEN")
  return { token, environment: paddleEnvironment() }
}

/**
 * One Paddle API call. `body` is sent as JSON. Looks up the global fetch per
 * call, so tests can stub it.
 */
export async function paddleRequest<T>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown
): Promise<T> {
  const key = apiKey()
  const response = await globalThis.fetch(
    `${PADDLE_API_BASE[paddleEnvironment()]}${path}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    }
  )
  type Body = { data?: T; error?: { code?: unknown } }
  let json: Body | null
  try {
    json = (await response.json()) as Body | null
  } catch {
    json = null
  }
  if (!response.ok) {
    const code = json?.error?.code
    throw new PaddleApiError(
      response.status,
      typeof code === "string" ? code : undefined
    )
  }
  if (!json || json.data === undefined) throw new PaddleApiError(502, "no_data")
  return json.data
}

// Webhook signatures --------------------------------------------------------

/** Accepted gap between `ts` and now; deliveries are deduped on event_id anyway. */
export const SIGNATURE_TOLERANCE_SECONDS = 300

/**
 * Verifies `Paddle-Signature: ts=…;h1=…`: HMAC-SHA256 of `${ts}:${rawBody}`
 * with the notification destination's secret key, hex, compared in
 * constant time. During a secret rotation several h1 values may be present;
 * any match passes.
 */
export function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): boolean {
  if (!header) return false
  let ts: string | undefined
  const signatures: string[] = []
  for (const part of header.split(";")) {
    const index = part.indexOf("=")
    if (index <= 0) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (name === "ts") ts = value
    else if (name === "h1" && value) signatures.push(value)
  }
  if (!ts || !/^\d+$/.test(ts) || signatures.length === 0) return false
  if (Math.abs(nowSeconds - Number(ts)) > SIGNATURE_TOLERANCE_SECONDS)
    return false
  const expected = createHmac("sha256", secret)
    .update(`${ts}:${rawBody}`)
    .digest()
  return signatures.some((signature) => {
    if (!/^[0-9a-f]+$/i.test(signature)) return false
    const given = Buffer.from(signature, "hex")
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
}

// Price ids (PADDLE_PRICE_*) --------------------------------------------------

export const PLAN_ENV = {
  starter: {
    monthly: "PADDLE_PRICE_STARTER_MONTHLY",
    annual: "PADDLE_PRICE_STARTER_ANNUAL",
  },
  plus: {
    monthly: "PADDLE_PRICE_PLUS_MONTHLY",
    annual: "PADDLE_PRICE_PLUS_ANNUAL",
  },
  ultra: {
    monthly: "PADDLE_PRICE_ULTRA_MONTHLY",
    annual: "PADDLE_PRICE_ULTRA_ANNUAL",
  },
} as const satisfies Record<PaidPlanId, Record<BillingInterval, string>>

export const PACK_ENV = {
  small: "PADDLE_PRICE_TOPUP_SMALL",
  medium: "PADDLE_PRICE_TOPUP_MEDIUM",
  large: "PADDLE_PRICE_TOPUP_LARGE",
} as const satisfies Record<TopupPackId, string>

export function planPriceId(
  plan: PaidPlanId,
  interval: BillingInterval
): string | undefined {
  return getEnv()[PLAN_ENV[plan][interval]]
}

export function packPriceId(pack: TopupPackId): string | undefined {
  return getEnv()[PACK_ENV[pack]]
}

export type PriceLookup =
  | { kind: "plan"; plan: PaidPlanId; interval: BillingInterval }
  | { kind: "pack"; pack: TopupPackId }

/** What a Paddle price id sells, by the env mapping; null for any other price. */
export function lookupPriceId(
  priceId: string | null | undefined
): PriceLookup | null {
  if (!priceId) return null
  for (const plan of PAID_PLAN_IDS)
    for (const interval of ["monthly", "annual"] as const)
      if (planPriceId(plan, interval) === priceId)
        return { kind: "plan", plan, interval }
  for (const pack of TOPUP_PACK_IDS)
    if (packPriceId(pack) === priceId) return { kind: "pack", pack }
  return null
}

/** Which plans and packs have a price id on this deployment (the pricing page's CTAs). */
export function configuredOffers(): {
  plans: Record<PaidPlanId, Record<BillingInterval, boolean>>
  packs: Record<TopupPackId, boolean>
} {
  const plans = {} as Record<PaidPlanId, Record<BillingInterval, boolean>>
  for (const plan of PAID_PLAN_IDS)
    plans[plan] = {
      monthly: Boolean(planPriceId(plan, "monthly")),
      annual: Boolean(planPriceId(plan, "annual")),
    }
  const packs = {} as Record<TopupPackId, boolean>
  for (const pack of TOPUP_PACK_IDS) packs[pack] = Boolean(packPriceId(pack))
  return { plans, packs }
}

/** The Paddle dashboard for this environment (admin links). */
export function paddleDashboardUrl(): string {
  return paddleEnvironment() === "production"
    ? "https://vendors.paddle.com"
    : "https://sandbox-vendors.paddle.com"
}
