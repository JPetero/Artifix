import "server-only"

import { z } from "zod"

import { getEnv } from "@/lib/env"

import { isPayoutProviderConfigured } from "../config"

import { requestJson } from "../http"
import {
  PayoutRejectedError,
  type PayoutProvider,
  type PayoutState,
} from "../types"

/**
 * GCash through Xendit disbursements (docs.xendit.co, read 2026-10-25):
 * POST https://api.xendit.co/v2/payouts with Basic auth (secret key),
 * `Idempotency-key`, `channel_code: "PH_GCASH"` and the wallet's mobile
 * number (leading 0) and registered name in `channel_properties`; amounts
 * are PHP, converted from the USD balance at XENDIT_USD_PHP_RATE. Xendit
 * now documents a v3 Payouts API (`/v3/payouts`, `api-version` header)
 * with a different body; v2 is kept until it is verified against a test key.
 */

const BASE = "https://api.xendit.co"

const fieldsSchema = z.object({
  accountNumber: z
    .string()
    .trim()
    .transform((value) => value.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^09\d{9}$/)),
  accountName: z.string().trim().min(2).max(100),
})

const PAID = new Set(["SUCCEEDED", "COMPLETED"])
const FAILED = new Set([
  "FAILED",
  "CANCELLED",
  "REVERSED",
  "REJECTED",
  "EXPIRED",
  "VOIDED",
])

type Payout = { id?: string; status?: string; failure_code?: string }

function auth(): Record<string, string> {
  const key = getEnv().XENDIT_SECRET_KEY
  if (!key) throw new PayoutRejectedError("Xendit is not configured")
  return {
    authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
    "content-type": "application/json",
  }
}

/** Whole pesos for `cents` US cents at the configured rate (rounded down). */
export function pesosFor(cents: number): number {
  const rate = getEnv().XENDIT_USD_PHP_RATE
  if (!rate) throw new PayoutRejectedError("XENDIT_USD_PHP_RATE is not set")
  return Math.floor((cents / 100) * rate)
}

function stateOf(payout: Payout, fallbackRef?: string): PayoutState {
  const providerRef = payout.id ?? fallbackRef
  const status = payout.status ?? "UNKNOWN"
  if (providerRef && PAID.has(status))
    return { status: "paid", providerRef, providerStatus: status }
  if (FAILED.has(status))
    return {
      status: "failed",
      ...(providerRef ? { providerRef } : {}),
      providerStatus: status,
      reason: `GCash payout ${status.toLowerCase()}${payout.failure_code ? ` (${payout.failure_code})` : ""}`,
    }
  if (!providerRef) throw new Error("Xendit payout id missing")
  return { status: "processing", providerRef, providerStatus: status }
}

export const gcashProvider: PayoutProvider = {
  id: "gcash",
  label: "GCash",
  description:
    "Paid in pesos to your GCash wallet (Philippines) through Xendit.",
  isConfigured: () => isPayoutProviderConfigured("xendit"),
  async onboard(input) {
    const parsed = fieldsSchema.safeParse(input.fields)
    if (!parsed.success)
      throw new PayoutRejectedError(
        "Enter your GCash number (09XXXXXXXXX) and the name registered on it."
      )
    const number = parsed.data.accountNumber
    return {
      status: "active",
      label: `GCash •••• ${number.slice(-4)}`,
      last4: number.slice(-4),
      currency: "PHP",
      secret: { accountNumber: number, accountName: parsed.data.accountName },
    }
  },
  async createPayout(input): Promise<PayoutState> {
    const number = input.secret?.accountNumber
    const name = input.secret?.accountName
    if (!number || !name) throw new PayoutRejectedError("GCash details missing")
    const amount = pesosFor(input.amountCents)
    if (amount < 1) throw new PayoutRejectedError("Amount too small for GCash")
    const { body } = await requestJson<Payout>("xendit", `${BASE}/v2/payouts`, {
      method: "POST",
      headers: { ...auth(), "idempotency-key": input.idempotencyKey },
      body: JSON.stringify({
        reference_id: input.requestId,
        channel_code: "PH_GCASH",
        channel_properties: {
          account_number: number,
          account_holder_name: name,
        },
        amount,
        currency: "PHP",
        description: "Artifix affiliate payout",
      }),
    })
    return stateOf(body)
  },
  async getStatus(request): Promise<PayoutState> {
    if (!request.providerRef)
      return { status: "failed", reason: "No GCash payout was created" }
    const { body } = await requestJson<Payout>(
      "xendit",
      `${BASE}/v2/payouts/${encodeURIComponent(request.providerRef)}`,
      { headers: auth() }
    )
    return stateOf(body, request.providerRef)
  },
}
