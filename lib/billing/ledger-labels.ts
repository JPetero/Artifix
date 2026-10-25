import type { CreditBucket, LedgerReason } from "@/lib/db/schemas"

/**
 * Credit history in plain words (/account/billing). Client-safe: the page
 * maps each ledger entry's reason and bucket to these labels.
 */

export const LEDGER_REASON_LABELS: Readonly<Record<LedgerReason, string>> = {
  generation_debit: "Generation",
  generation_refund: "Refund for a failed or blocked generation",
  subscription_grant: "Monthly plan credits",
  subscription_reset: "Plan credits renewed",
  topup_purchase: "Credit pack purchase",
  signup_bonus: "Sign-up bonus",
  admin_adjust: "Adjustment by support",
  payment_refund: "Credits removed after a payment refund",
  generation_settle:
    "Unused credits returned (the generation cost less than reserved)",
}

export const BUCKET_LABELS: Readonly<Record<CreditBucket, string>> = {
  subscription: "Plan credits",
  topup: "Pack credits",
}

/** The label for a ledger entry; a plan reset that lowered the bucket reads as such. */
export function ledgerEntryLabel(entry: {
  reason: LedgerReason
  delta: number
  refType?: string
}): string {
  if (
    entry.reason === "subscription_reset" &&
    entry.refType === "paddle_subscription"
  )
    return "Plan ended: plan credits removed"
  if (entry.reason === "subscription_reset" && entry.delta < 0)
    return "Plan credits reset to your allowance"
  return LEDGER_REASON_LABELS[entry.reason] ?? "Credit change"
}
