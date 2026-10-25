import "server-only"

import { z } from "zod"

import { maskEmail } from "@/lib/affiliates/format"
import { getEnv } from "@/lib/env"

import { isPayoutProviderConfigured } from "../config"

import { centsToDecimal, requestJson } from "../http"
import {
  PayoutRejectedError,
  type PayoutProvider,
  type PayoutState,
} from "../types"

/**
 * PayPal Payouts API v1 (developer.paypal.com/docs/api/payments.payouts-batch/v1,
 * read 2026-10-25): OAuth client credentials, then POST /v1/payments/payouts
 * with one EMAIL item. `PayPal-Request-Id` is the idempotency key, and
 * PayPal refuses a `sender_batch_id` (our request id) reused within 30
 * days. Status: GET /v1/payments/payouts/{payout_batch_id}.
 */

const BASE = {
  live: "https://api-m.paypal.com",
  sandbox: "https://api-m.sandbox.paypal.com",
} as const

let token: { value: string; expiresAt: number; key: string } | undefined

function base(): string {
  return BASE[getEnv().PAYPAL_ENV]
}

async function accessToken(): Promise<string> {
  const { PAYPAL_CLIENT_ID: id, PAYPAL_CLIENT_SECRET: secret } = getEnv()
  if (!id || !secret) throw new PayoutRejectedError("PayPal is not configured")
  const key = `${id}:${getEnv().PAYPAL_ENV}`
  if (token && token.key === key && token.expiresAt > Date.now())
    return token.value
  const { body } = await requestJson<{
    access_token?: string
    expires_in?: number
  }>("paypal", `${base()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  })
  if (!body.access_token) throw new Error("PayPal token missing")
  token = {
    value: body.access_token,
    key,
    expiresAt: Date.now() + Math.max(60, (body.expires_in ?? 300) - 60) * 1000,
  }
  return token.value
}

const FAILED = new Set([
  "FAILED",
  "RETURNED",
  "BLOCKED",
  "REFUNDED",
  "REVERSED",
  "DENIED",
  "CANCELED",
])

const fieldsSchema = z.object({ email: z.email().max(127) })

type Batch = {
  batch_header?: { payout_batch_id?: string; batch_status?: string }
  items?: { transaction_status?: string }[]
}

export const paypalProvider: PayoutProvider = {
  id: "paypal",
  label: "PayPal",
  description: "Paid to the email address of your PayPal account.",
  isConfigured: () => isPayoutProviderConfigured("paypal"),
  async onboard(input) {
    const parsed = fieldsSchema.safeParse(input.fields)
    if (!parsed.success)
      throw new PayoutRejectedError("Enter the email of your PayPal account.")
    const email = parsed.data.email.toLowerCase()
    return {
      status: "active",
      label: `PayPal ${maskEmail(email)}`,
      secret: { email },
    }
  },
  async createPayout(input): Promise<PayoutState> {
    const email = input.secret?.email
    if (!email) throw new PayoutRejectedError("PayPal email missing")
    const { body } = await requestJson<Batch>(
      "paypal",
      `${base()}/v1/payments/payouts`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${await accessToken()}`,
          "content-type": "application/json",
          "paypal-request-id": input.idempotencyKey,
        },
        body: JSON.stringify({
          sender_batch_header: {
            sender_batch_id: input.requestId,
            email_subject: "You have an Artifix affiliate payout",
            email_message: "Thanks for sharing Artifix.",
          },
          items: [
            {
              recipient_type: "EMAIL",
              amount: {
                value: centsToDecimal(input.amountCents),
                currency: "USD",
              },
              receiver: email,
              note: "Artifix affiliate payout",
              sender_item_id: input.requestId,
            },
          ],
        }),
      }
    )
    const id = body.batch_header?.payout_batch_id
    if (!id) throw new Error("PayPal payout id missing")
    return {
      status: "processing",
      providerRef: id,
      providerStatus: body.batch_header?.batch_status ?? "PENDING",
    }
  },
  async getStatus(request): Promise<PayoutState> {
    if (!request.providerRef)
      return { status: "failed", reason: "No PayPal payout was created" }
    const { body } = await requestJson<Batch>(
      "paypal",
      `${base()}/v1/payments/payouts/${encodeURIComponent(request.providerRef)}`,
      { headers: { authorization: `Bearer ${await accessToken()}` } }
    )
    const batch = body.batch_header?.batch_status ?? ""
    const item = body.items?.[0]?.transaction_status ?? ""
    const providerRef = request.providerRef
    if (item === "SUCCESS")
      return { status: "paid", providerRef, providerStatus: item }
    if (FAILED.has(item) || batch === "DENIED")
      return {
        status: "failed",
        providerRef,
        providerStatus: item || batch,
        reason: `PayPal: ${(item || batch).toLowerCase()}`,
      }
    return { status: "processing", providerRef, providerStatus: item || batch }
  },
}
