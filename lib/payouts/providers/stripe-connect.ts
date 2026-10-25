import "server-only"

import type Stripe from "stripe"

import { getStripe } from "@/lib/billing/stripe"
import { getEnv } from "@/lib/env"

import { isPayoutProviderConfigured } from "../config"

import {
  PayoutRejectedError,
  type OnboardResult,
  type PayoutMethodRecord,
  type PayoutProvider,
  type PayoutState,
} from "../types"

/**
 * Stripe Connect Express (decision 13.30): the affiliate onboards on
 * Stripe's hosted pages (Account Links) and adds a debit card (Visa or
 * Mastercard) or a bank account there; Stripe holds them. A payout is a
 * Transfer from the platform balance to the connected account; Stripe then
 * pays it out on the account's schedule.
 */

const LABEL = "Stripe (debit card or bank)"

function externalLabel(account: Stripe.Account): {
  label: string
  last4?: string
} {
  const first = account.external_accounts?.data?.[0] as
    | { object?: string; last4?: string; brand?: string; bank_name?: string }
    | undefined
  if (!first?.last4) return { label: LABEL }
  const name =
    first.object === "card"
      ? (first.brand ?? "Card")
      : (first.bank_name ?? "Bank")
  return { label: `Stripe: ${name} •••• ${first.last4}`, last4: first.last4 }
}

function accountState(account: Stripe.Account): Partial<OnboardResult> {
  const ready = Boolean(account.payouts_enabled && account.details_submitted)
  return {
    status: ready ? "active" : "pending_onboarding",
    providerRef: account.id,
    ...externalLabel(account),
  }
}

export const stripeConnectProvider: PayoutProvider = {
  id: "stripe_connect",
  label: "Visa / Mastercard or bank (Stripe)",
  description:
    "Connect a debit card or bank account on Stripe's secure page. Stripe keeps the details.",
  isConfigured: () =>
    isPayoutProviderConfigured("stripe_connect") &&
    getEnv().STRIPE_CONNECT_ENABLED === true,
  async onboard(input) {
    const stripe = getStripe()
    let accountId = input.existing?.providerRef
    if (!accountId) {
      const account = await stripe.accounts.create(
        {
          type: "express",
          email: input.email,
          capabilities: { transfers: { requested: true } },
          metadata: { userId: input.userId },
        },
        { idempotencyKey: `connect-account-${input.userId}` }
      )
      accountId = account.id
    }
    if (input.existing?.status === "active") {
      // Card and bank changes happen in the Express dashboard.
      const login = await stripe.accounts.createLoginLink(accountId)
      return {
        status: "active",
        providerRef: accountId,
        label: input.existing.label,
        redirectUrl: login.url,
      }
    }
    const link = await stripe.accountLinks.create({
      account: accountId,
      type: "account_onboarding",
      refresh_url: input.refreshUrl,
      return_url: input.returnUrl,
    })
    return {
      status: "pending_onboarding",
      providerRef: accountId,
      label: LABEL,
      redirectUrl: link.url,
    }
  },
  async refresh(method: PayoutMethodRecord) {
    if (!method.providerRef) return {}
    const account = await getStripe().accounts.retrieve(method.providerRef)
    return accountState(account)
  },
  async createPayout(input): Promise<PayoutState> {
    const destination = input.method.providerRef
    if (!destination) throw new PayoutRejectedError("Stripe account not linked")
    try {
      const transfer = await getStripe().transfers.create(
        {
          amount: input.amountCents,
          currency: "usd",
          destination,
          description: "Artifix affiliate payout",
          transfer_group: input.requestId,
          metadata: { payoutRequestId: input.requestId },
        },
        { idempotencyKey: input.idempotencyKey }
      )
      return {
        status: "paid",
        providerRef: transfer.id,
        providerStatus: "transferred",
      }
    } catch (caught) {
      const error = caught as { type?: unknown; code?: unknown }
      if (error.type === "StripeInvalidRequestError")
        return {
          status: "failed",
          reason: `Stripe refused the transfer (${String(error.code ?? "invalid_request")})`,
        }
      throw caught
    }
  },
  async getStatus(request): Promise<PayoutState> {
    if (!request.providerRef)
      return { status: "failed", reason: "No Stripe transfer was created" }
    const transfer = await getStripe().transfers.retrieve(request.providerRef)
    if (transfer.reversed)
      return {
        status: "failed",
        providerRef: transfer.id,
        providerStatus: "reversed",
        reason: "Stripe transfer reversed",
      }
    return {
      status: "paid",
      providerRef: transfer.id,
      providerStatus: "transferred",
    }
  },
}
