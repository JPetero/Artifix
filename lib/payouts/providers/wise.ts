import "server-only"

import { z } from "zod"

import { maskEmail } from "@/lib/affiliates/format"
import { getEnv } from "@/lib/env"

import { isPayoutProviderConfigured } from "../config"

import { requestJson, uuidFromKey } from "../http"
import {
  PayoutRejectedError,
  type PayoutProvider,
  type PayoutState,
} from "../types"

/**
 * Wise Platform API (docs.wise.com, read 2026-10-25). The affiliate gives
 * the email, name and currency of their Wise recipient; we create an
 * "email" recipient and Wise collects the bank details from the recipient
 * itself, so they never reach us (needs verification: the current docs
 * list currency-specific recipient types and no longer show the email
 * type). A payout is a quote from USD, a transfer (`customerTransactionId`
 * is a UUID derived from our idempotency key, Wise's own duplicate check)
 * and its funding from the Wise balance. Paths follow the classic
 * /v1 and /v3 routes; the docs now also show versioned /2026Q4 routes for
 * accounts, transfers and funding.
 */

const BASE = {
  live: "https://api.wise.com",
  sandbox: "https://api.sandbox.transferwise.tech",
} as const

function config() {
  const env = getEnv()
  if (!env.WISE_API_TOKEN || !env.WISE_PROFILE_ID)
    throw new PayoutRejectedError("Wise is not configured")
  return {
    base: BASE[env.WISE_ENV],
    profile: env.WISE_PROFILE_ID,
    headers: {
      authorization: `Bearer ${env.WISE_API_TOKEN}`,
      "content-type": "application/json",
    },
  }
}

const CURRENCIES = ["USD", "EUR", "GBP", "PHP", "AUD", "CAD", "SGD"] as const

const fieldsSchema = z.object({
  email: z.email().max(200),
  accountHolderName: z.string().trim().min(2).max(100),
  currency: z.enum(CURRENCIES),
})

const PAID = new Set(["outgoing_payment_sent"])
const FAILED = new Set(["cancelled", "funds_refunded", "charged_back"])

type Transfer = { id?: number; status?: string }

async function transferStatus(id: string): Promise<string> {
  const { base, headers } = config()
  const { body } = await requestJson<Transfer>(
    "wise",
    `${base}/v1/transfers/${encodeURIComponent(id)}`,
    { headers }
  )
  return body.status ?? "unknown"
}

function stateOf(id: string, status: string): PayoutState {
  if (PAID.has(status))
    return { status: "paid", providerRef: id, providerStatus: status }
  if (FAILED.has(status))
    return {
      status: "failed",
      providerRef: id,
      providerStatus: status,
      reason: `Wise: ${status.replace(/_/g, " ")}`,
    }
  return { status: "processing", providerRef: id, providerStatus: status }
}

export const wiseProvider: PayoutProvider = {
  id: "wise",
  label: "Wise",
  description:
    "Wise emails you to collect your bank details, then sends each payout in your currency.",
  isConfigured: () => isPayoutProviderConfigured("wise"),
  async onboard(input) {
    const parsed = fieldsSchema.safeParse(input.fields)
    if (!parsed.success)
      throw new PayoutRejectedError(
        "Enter the recipient's email, full name and currency."
      )
    const { base, profile, headers } = config()
    const { body } = await requestJson<{ id?: number }>(
      "wise",
      `${base}/v1/accounts`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          profile,
          accountHolderName: parsed.data.accountHolderName,
          currency: parsed.data.currency,
          type: "email",
          details: { email: parsed.data.email },
        }),
      }
    )
    if (!body.id) throw new Error("Wise recipient id missing")
    return {
      status: "active",
      providerRef: String(body.id),
      label: `Wise ${maskEmail(parsed.data.email)} (${parsed.data.currency})`,
      currency: parsed.data.currency,
    }
  },
  async createPayout(input): Promise<PayoutState> {
    const { base, profile, headers } = config()
    const recipient = input.method.providerRef
    if (!recipient) throw new PayoutRejectedError("Wise recipient missing")
    let transferId = input.providerRef
    if (!transferId) {
      const quote = await requestJson<{ id?: string }>(
        "wise",
        `${base}/v3/profiles/${profile}/quotes`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            sourceCurrency: "USD",
            targetCurrency: input.method.currency ?? "USD",
            sourceAmount: input.amountCents / 100,
            targetAccount: Number(recipient),
          }),
        }
      )
      if (!quote.body.id) throw new Error("Wise quote id missing")
      const transfer = await requestJson<Transfer>(
        "wise",
        `${base}/v1/transfers`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            targetAccount: Number(recipient),
            quoteUuid: quote.body.id,
            customerTransactionId: await uuidFromKey(input.idempotencyKey),
            details: { reference: "Artifix payout" },
          }),
        }
      )
      if (!transfer.body.id) throw new Error("Wise transfer id missing")
      transferId = String(transfer.body.id)
    }
    try {
      // Funded already (an earlier answer was lost): do not fund twice.
      const status = await transferStatus(transferId)
      if (status !== "incoming_payment_waiting")
        return stateOf(transferId, status)
      const funded = await requestJson<{ status?: string; errorCode?: string }>(
        "wise",
        `${base}/v3/profiles/${profile}/transfers/${transferId}/payments`,
        { method: "POST", headers, body: JSON.stringify({ type: "BALANCE" }) }
      )
      if (funded.body.status === "REJECTED")
        return {
          status: "failed",
          providerRef: transferId,
          providerStatus: "REJECTED",
          reason: `Wise refused funding (${funded.body.errorCode ?? "rejected"})`,
        }
      return {
        status: "processing",
        providerRef: transferId,
        providerStatus: "processing",
        step: "funded",
      }
    } catch {
      // The transfer exists; the sync job funds it on the next attempt.
      return {
        status: "processing",
        providerRef: transferId,
        providerStatus: "incoming_payment_waiting",
        step: "created",
      }
    }
  },
  async getStatus(request): Promise<PayoutState> {
    if (!request.providerRef)
      return { status: "failed", reason: "No Wise transfer was created" }
    return stateOf(
      request.providerRef,
      await transferStatus(request.providerRef)
    )
  },
}
