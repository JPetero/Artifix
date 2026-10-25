/**
 * Stable error codes the billing paths return to the browser (decision
 * 13.28). They travel on a failed ActionResult as `code` (with numbers in
 * `details`), so the UI can react without parsing messages. Safe to import
 * from client and server code.
 */

export const BILLING_ERROR_CODES = {
  /** Not enough credits: the generator opens the upgrade modal. */
  INSUFFICIENT_CREDITS: "INSUFFICIENT_CREDITS",
  /** The price moved since it was shown: refresh it and ask again. */
  PRICE_CHANGED: "PRICE_CHANGED",
  /** The model (or this configuration of it) has no price: unavailable. */
  PRICE_UNAVAILABLE: "PRICE_UNAVAILABLE",
  /** Paddle keys or price ids are not set on this deployment. */
  BILLING_NOT_CONFIGURED: "BILLING_NOT_CONFIGURED",
  /** A plan checkout while a subscription is active: manage it in the portal. */
  ALREADY_SUBSCRIBED: "ALREADY_SUBSCRIBED",
} as const

export type BillingErrorCode =
  (typeof BILLING_ERROR_CODES)[keyof typeof BILLING_ERROR_CODES]

export const BILLING_MESSAGES = {
  insufficient: "You don't have enough credits for this generation.",
  priceChanged:
    "The price of this generation just changed. Check the new price and try again.",
  priceUnavailable:
    "This model isn't available right now. Pick another model or setting.",
  durationUnknown:
    "We couldn't read the length of your video. Upload it again or use another file.",
  notConfigured: "Billing isn't configured yet. Try again later.",
  planUnavailable: "This plan isn't available yet. Try again later.",
  packUnavailable: "This credit pack isn't available yet. Try again later.",
  alreadySubscribed:
    "You already have a plan. Change or cancel it from Billing.",
  checkoutFailed: "Could not start checkout. Try again.",
  portalFailed: "Could not open billing. Try again.",
  noBillingProfile:
    "There's nothing to manage yet. Billing opens after your first purchase.",
  planChangeFailed:
    "We couldn't change your plan. Check your payment method in Billing and try again.",
  signIn: "Sign in to buy credits.",
} as const

/** Numbers that come with a code, e.g. the cost and balance on INSUFFICIENT_CREDITS. */
export type BillingErrorDetails = {
  /** Credits the run needs (INSUFFICIENT_CREDITS, PRICE_CHANGED). */
  cost?: number
  /** The user's total balance (INSUFFICIENT_CREDITS). */
  balance?: number
  /** Credits missing: cost − balance (INSUFFICIENT_CREDITS). */
  needed?: number
}

/** True when `error` (a failed ActionResult or a thrown ActionError) carries `code`. */
export function hasErrorCode(error: unknown, code: BillingErrorCode): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  )
}
