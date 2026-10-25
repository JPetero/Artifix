import "server-only"

import { ObjectId } from "mongodb"
import type Stripe from "stripe"
import { z } from "zod"

import { resolveCheckoutDiscount } from "@/lib/affiliates/payments"
import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"
import { UserError } from "@/lib/studio/action-result"

import { BILLING_ERROR_CODES, BILLING_MESSAGES } from "./errors"
import {
  INTERVALS,
  PAID_PLAN_IDS,
  PLANS,
  TOPUP_PACK_IDS,
  TOPUP_PACKS,
  planFor,
  topupCredits,
  type BillingInterval,
  type PaidPlanId,
  type TopupPackId,
} from "./plans"
import {
  BillingNotConfiguredError,
  getStripe,
  packPriceId,
  planPriceId,
} from "./stripe"

/**
 * Checkout and the Customer Portal (brief §8). Each signed-in user gets one
 * Stripe customer, created lazily with `metadata.userId`. Checkout Sessions
 * carry `client_reference_id` = userId and our metadata (plan or pack and,
 * for packs, the credits it grants), which the signed webhook trusts; the
 * browser never chooses an amount.
 */

export const checkoutInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("subscription"),
    plan: z.enum(PAID_PLAN_IDS as unknown as [PaidPlanId, ...PaidPlanId[]]),
    interval: z.enum(INTERVALS),
  }),
  z.object({
    kind: z.literal("topup"),
    pack: z.enum(TOPUP_PACK_IDS),
  }),
])

export type CheckoutInput = z.infer<typeof checkoutInputSchema>

export type RedirectTarget = {
  url: string
  /** "portal" when an active subscriber asked for a plan: they change it there. */
  kind: "checkout" | "portal"
}

/** Subscription states that already hold a plan (a second one is never sold). */
const LIVE_SUBSCRIPTION = new Set(["active", "trialing", "past_due", "unpaid"])

const VERIFY_MS = 10 * 60_000
const verified = new Map<string, number>()

function notConfigured(message: string = BILLING_MESSAGES.notConfigured) {
  return new UserError(message, {
    code: BILLING_ERROR_CODES.BILLING_NOT_CONFIGURED,
  })
}

function billingUrl(query: string): string {
  return `${getEnv().APP_URL}/account/billing?${query}`
}

/**
 * The Stripe price must sell what plans.ts shows: USD, the same amount and,
 * for plans, the same interval. A mismatch refuses checkout and alerts.
 */
async function verifyPrice(
  stripe: Stripe,
  priceId: string,
  expected: { cents: number; interval?: "month" | "year" }
): Promise<void> {
  const at = verified.get(priceId)
  if (at && Date.now() - at < VERIFY_MS) return
  const price = await stripe.prices.retrieve(priceId)
  const ok =
    price.active &&
    price.currency === "usd" &&
    price.unit_amount === expected.cents &&
    (expected.interval
      ? price.recurring?.interval === expected.interval &&
        (price.recurring.interval_count ?? 1) === 1
      : price.type === "one_time")
  if (!ok) {
    console.error("[billing][alert] Stripe price does not match plans.ts", {
      priceId,
      expectedCents: expected.cents,
      unitAmount: price.unit_amount,
      currency: price.currency,
      interval: price.recurring?.interval ?? "one_time",
      active: price.active,
    })
    throw notConfigured(BILLING_MESSAGES.planUnavailable)
  }
  verified.set(priceId, Date.now())
}

/** The user's Stripe customer id, created on first use (idempotently). */
export async function ensureStripeCustomer(
  stripe: Stripe,
  userId: string
): Promise<string> {
  const { users } = await getCollections()
  const _id = new ObjectId(userId)
  const user = await users.findOne(
    { _id },
    { projection: { email: 1, stripeCustomerId: 1 } }
  )
  if (!user) throw new UserError(BILLING_MESSAGES.signIn)
  if (user.stripeCustomerId) return user.stripeCustomerId
  const customer = await stripe.customers.create(
    { email: user.email, metadata: { userId } },
    // Two checkouts at once create one customer.
    { idempotencyKey: `customer-${userId}` }
  )
  const updated = await users.findOneAndUpdate(
    { _id, stripeCustomerId: { $exists: false } },
    { $set: { stripeCustomerId: customer.id } },
    { returnDocument: "after", projection: { stripeCustomerId: 1 } }
  )
  if (updated?.stripeCustomerId) return updated.stripeCustomerId
  const again = await users.findOne(
    { _id },
    { projection: { stripeCustomerId: 1 } }
  )
  return again?.stripeCustomerId ?? customer.id
}

async function portalSession(stripe: Stripe, customer: string) {
  const session = await stripe.billingPortal.sessions.create({
    customer,
    return_url: billingUrl("portal=returned"),
  })
  return session.url
}

export type CheckoutOptions = {
  /** The affiliate code the buyer applied (decision 13.30), from its cookie. */
  affiliateCode?: string | null
}

/**
 * A Checkout Session URL for a plan or a credit pack. With an affiliate
 * discount (an open referral window, or an applied code) the session
 * carries it in `discounts` and the code in its metadata, and Stripe's own
 * promotion-code field is off so codes never stack.
 */
export async function createCheckoutForUser(
  userId: string,
  data: unknown,
  options: CheckoutOptions = {}
): Promise<RedirectTarget> {
  const parsed = checkoutInputSchema.safeParse(data)
  if (!parsed.success) throw new UserError(BILLING_MESSAGES.checkoutFailed)
  const input = parsed.data
  let stripe: Stripe
  try {
    stripe = getStripe()
  } catch (caught) {
    if (caught instanceof BillingNotConfiguredError) throw notConfigured()
    throw caught
  }

  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { plan: 1, subscription: 1 } }
  )
  if (!user) throw new UserError(BILLING_MESSAGES.signIn)

  if (input.kind === "subscription") {
    const priceId = planPriceId(input.plan, input.interval)
    if (!priceId) throw notConfigured(BILLING_MESSAGES.planUnavailable)
    const customer = await ensureStripeCustomer(stripe, userId)
    // One plan at a time: subscribers change plans in the portal.
    if (user.subscription && LIVE_SUBSCRIPTION.has(user.subscription.status))
      return { url: await portalSession(stripe, customer), kind: "portal" }
    const plan = PLANS[input.plan]
    await verifyPrice(stripe, priceId, {
      cents: Math.round(plan.priceUsd[input.interval] * 100),
      interval: input.interval === "annual" ? "year" : "month",
    })
    const discount = await resolveCheckoutDiscount(
      stripe,
      userId,
      options.affiliateCode,
      "subscription"
    )
    const metadata = {
      userId,
      kind: "subscription",
      plan: input.plan,
      interval: input.interval,
      ...discount?.metadata,
    }
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      client_reference_id: userId,
      line_items: [{ price: priceId, quantity: 1 }],
      metadata,
      subscription_data: { metadata },
      ...(discount
        ? { discounts: discount.discounts }
        : { allow_promotion_codes: true }),
      success_url: billingUrl(
        "checkout=success&session_id={CHECKOUT_SESSION_ID}"
      ),
      cancel_url: billingUrl("checkout=canceled"),
    })
    if (!session.url) throw new UserError(BILLING_MESSAGES.checkoutFailed)
    return { url: session.url, kind: "checkout" }
  }

  const priceId = packPriceId(input.pack)
  if (!priceId) throw notConfigured(BILLING_MESSAGES.packUnavailable)
  const pack = TOPUP_PACKS[input.pack]
  await verifyPrice(stripe, priceId, { cents: Math.round(pack.priceUsd * 100) })
  const customer = await ensureStripeCustomer(stripe, userId)
  // The plan at purchase time sets the credits; the webhook grants exactly these.
  const credits = topupCredits(input.pack, user.plan)
  const discount = await resolveCheckoutDiscount(
    stripe,
    userId,
    options.affiliateCode,
    "payment"
  )
  const metadata = {
    userId,
    kind: "topup",
    pack: input.pack,
    credits: String(credits),
    plan: planFor(user.plan).id,
    ...discount?.metadata,
  }
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer,
    client_reference_id: userId,
    line_items: [{ price: priceId, quantity: 1 }],
    metadata,
    ...(discount ? { discounts: discount.discounts } : {}),
    payment_intent_data: { metadata },
    success_url: billingUrl(
      "checkout=success&session_id={CHECKOUT_SESSION_ID}"
    ),
    cancel_url: billingUrl("checkout=canceled"),
  })
  if (!session.url) throw new UserError(BILLING_MESSAGES.checkoutFailed)
  return { url: session.url, kind: "checkout" }
}

/** A Customer Portal URL (plan changes, cancellation, invoices, cards). */
export async function createPortalForUser(
  userId: string
): Promise<RedirectTarget> {
  let stripe: Stripe
  try {
    stripe = getStripe()
  } catch (caught) {
    if (caught instanceof BillingNotConfiguredError) throw notConfigured()
    throw caught
  }
  const customer = await ensureStripeCustomer(stripe, userId)
  return { url: await portalSession(stripe, customer), kind: "portal" }
}

export type { BillingInterval, PaidPlanId, TopupPackId }
