import type { WithId } from "mongodb"

import type {
  PayoutMethodDocument,
  PayoutMethodId,
  PayoutRequestDocument,
} from "@/lib/db/schemas"

/**
 * The payout provider seam (decision 13.30). Each method (Stripe Connect,
 * PayPal, Wise, GCash via Xendit, and the development mock) implements it.
 * Every call that moves money carries `idempotencyKey`; providers keep card
 * and bank numbers, we keep their reference.
 */

export type PayoutMethodRecord = WithId<PayoutMethodDocument>
export type PayoutRequestRecord = WithId<PayoutRequestDocument>

/** What a provider says about one payout. */
export type PayoutState =
  | {
      status: "processing"
      providerRef: string
      providerStatus?: string
      step?: string
    }
  | { status: "paid"; providerRef: string; providerStatus?: string }
  | {
      status: "failed"
      providerRef?: string
      providerStatus?: string
      reason: string
    }

export type CreatePayoutInput = {
  requestId: string
  idempotencyKey: string
  amountCents: number
  currency: "usd"
  method: PayoutMethodRecord
  /** The unsealed value the method needs (PayPal email, GCash number). */
  secret?: Record<string, string>
  /** Progress from an earlier attempt (Wise: the transfer before funding). */
  providerRef?: string
  step?: string
}

export type OnboardInput = {
  userId: string
  email: string
  /** The form's fields, validated by the provider's schema. */
  fields: Record<string, string>
  existing: PayoutMethodRecord | null
  returnUrl: string
  refreshUrl: string
}

export type OnboardResult = {
  status: PayoutMethodDocument["status"]
  providerRef?: string
  label: string
  last4?: string
  currency?: string
  /** Values sealed for later payouts (never shown again). */
  secret?: Record<string, string>
  /** Send the browser here to finish (Stripe Connect onboarding). */
  redirectUrl?: string
}

export interface PayoutProvider {
  id: PayoutMethodId
  label: string
  /** One line for the method picker. */
  description: string
  /** Hidden from affiliates (and refused) unless configured. */
  isConfigured(): boolean
  /** Links or re-links the method. */
  onboard(input: OnboardInput): Promise<OnboardResult>
  /** Re-reads the account (Stripe Connect after onboarding). */
  refresh?(method: PayoutMethodRecord): Promise<Partial<OnboardResult>>
  createPayout(input: CreatePayoutInput): Promise<PayoutState>
  getStatus(
    request: PayoutRequestRecord,
    method: PayoutMethodRecord | null
  ): Promise<PayoutState>
}

/** A refusal that retrying will not change (bad recipient, rejected by the provider). */
export class PayoutRejectedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PayoutRejectedError"
  }
}

/** A provider answered with an error status (retried by the sync job). */
export class PayoutProviderError extends Error {
  readonly status: number
  constructor(provider: string, status: number) {
    super(`${provider} answered ${status}`)
    this.name = "PayoutProviderError"
    this.status = status
  }
}
