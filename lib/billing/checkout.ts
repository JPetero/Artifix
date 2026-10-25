import "server-only"

import { ObjectId } from "mongodb"
import { z } from "zod"

import { resolveCheckoutDiscount } from "@/lib/affiliates/payments"
import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"
import { UserError } from "@/lib/studio/action-result"

import { BILLING_ERROR_CODES, BILLING_MESSAGES } from "./errors"
import {
  BillingNotConfiguredError,
  PaddleApiError,
  isPaddleConfigured,
  packPriceId,
  paddleClientConfig,
  paddleRequest,
  planPriceId,
  type PaddleEnvironment,
} from "./paddle"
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

/**
 * Checkout, plan changes and the customer portal on Paddle Billing (brief
 * §8, decision 13.39). The server creates each checkout's transaction
 * (`POST /transactions`) with the price, our `custom_data` (userId, kind,
 * plan or pack, affiliateCode) and any affiliate discount, and the browser
 * opens it with Paddle.js (`Paddle.Checkout.open({ transactionId })`), so
 * it never chooses an amount. The webhook still trusts only what Paddle
 * signs: the price ids it sold and the totals it charged.
 *
 * Paddle creates the customer at checkout; the webhook stores its id
 * (`paddleCustomerId`), which later checkouts reuse and the portal needs.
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

/** Where the browser goes next. */
export type RedirectTarget =
  /** Open Paddle.js on this transaction; it redirects to `successUrl` when paid. */
  | {
      kind: "checkout"
      transactionId: string
      clientToken: string
      environment: PaddleEnvironment
      successUrl: string
    }
  /** The customer portal (cancel, payment method, invoices). */
  | { kind: "portal"; url: string }
  /** An active plan was switched in place; reload this page. */
  | { kind: "changed"; url: string }

/** Subscription states that already hold a plan (a second one is never sold). */
const LIVE_SUBSCRIPTION = new Set(["active", "trialing", "past_due"])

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

/** Runs a Paddle step; a missing key reads as "not configured". */
async function paddle<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step()
  } catch (caught) {
    if (caught instanceof BillingNotConfiguredError) throw notConfigured()
    throw caught
  }
}

type PaddlePrice = {
  id: string
  status: string
  billing_cycle: { interval: string; frequency: number } | null
  unit_price: { amount: string; currency_code: string }
}

/**
 * The Paddle price must sell what plans.ts shows: USD, the same amount and,
 * for plans, a 1-month or 1-year cycle (none for packs). A mismatch refuses
 * checkout and alerts.
 */
async function verifyPrice(
  priceId: string,
  expected: { cents: number; interval?: "month" | "year" }
): Promise<void> {
  const at = verified.get(priceId)
  if (at && Date.now() - at < VERIFY_MS) return
  const price = await paddleRequest<PaddlePrice>(
    "GET",
    `/prices/${encodeURIComponent(priceId)}`
  )
  const cycle = price.billing_cycle
  const ok =
    price.status === "active" &&
    price.unit_price?.currency_code === "USD" &&
    price.unit_price?.amount === String(expected.cents) &&
    (expected.interval
      ? cycle?.interval === expected.interval && cycle.frequency === 1
      : cycle === null)
  if (!ok) {
    console.error("[billing][alert] Paddle price does not match plans.ts", {
      priceId,
      expectedCents: expected.cents,
      amount: price.unit_price?.amount,
      currency: price.unit_price?.currency_code,
      interval: cycle ? `${cycle.frequency} ${cycle.interval}` : "one_time",
      status: price.status,
    })
    throw notConfigured(BILLING_MESSAGES.planUnavailable)
  }
  verified.set(priceId, Date.now())
}

/** Drops the price checks cached so far (tests). */
export function resetVerifiedPrices(): void {
  verified.clear()
}

type PaddleTransaction = { id: string; status: string }

async function createTransaction(input: {
  priceId: string
  customerId?: string
  customData: Record<string, string>
  discountId?: string
}): Promise<RedirectTarget> {
  const client = paddleClientConfig()
  const transaction = await paddleRequest<PaddleTransaction>(
    "POST",
    "/transactions",
    {
      items: [{ price_id: input.priceId, quantity: 1 }],
      ...(input.customerId ? { customer_id: input.customerId } : {}),
      custom_data: input.customData,
      ...(input.discountId ? { discount_id: input.discountId } : {}),
      collection_mode: "automatic",
    }
  )
  if (!transaction?.id?.startsWith("txn_"))
    throw new UserError(BILLING_MESSAGES.checkoutFailed)
  return {
    kind: "checkout",
    transactionId: transaction.id,
    clientToken: client.token,
    environment: client.environment,
    successUrl: billingUrl("checkout=success"),
  }
}

type PortalSession = {
  urls: {
    general: { overview: string }
    subscriptions: { id: string; view_subscription: string }[]
  }
}

async function portalUrl(
  customerId: string,
  subscriptionId?: string
): Promise<string> {
  const session = await paddleRequest<PortalSession>(
    "POST",
    `/customers/${encodeURIComponent(customerId)}/portal-sessions`,
    subscriptionId ? { subscription_ids: [subscriptionId] } : {}
  )
  const url = session?.urls?.general?.overview
  if (!url) throw new UserError(BILLING_MESSAGES.portalFailed)
  return url
}

export type CheckoutOptions = {
  /** The affiliate code the buyer applied (decision 13.30), from its cookie. */
  affiliateCode?: string | null
}

/**
 * A checkout for a plan or a credit pack. An active subscriber who picks
 * another plan or interval is switched in place (prorated, charged now,
 * refused if the payment fails); the same plan opens the portal. With an
 * affiliate discount (an open referral window, or an applied code) the
 * transaction carries it and the code goes in its custom_data.
 */
export async function createCheckoutForUser(
  userId: string,
  data: unknown,
  options: CheckoutOptions = {}
): Promise<RedirectTarget> {
  const parsed = checkoutInputSchema.safeParse(data)
  if (!parsed.success) throw new UserError(BILLING_MESSAGES.checkoutFailed)
  const input = parsed.data
  if (!isPaddleConfigured()) throw notConfigured()

  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { plan: 1, subscription: 1, paddleCustomerId: 1 } }
  )
  if (!user) throw new UserError(BILLING_MESSAGES.signIn)
  const customerId = user.paddleCustomerId

  if (input.kind === "subscription") {
    const priceId = planPriceId(input.plan, input.interval)
    if (!priceId) throw notConfigured(BILLING_MESSAGES.planUnavailable)
    const plan = PLANS[input.plan]
    const expected = {
      cents: Math.round(plan.priceUsd[input.interval] * 100),
      interval:
        input.interval === "annual" ? ("year" as const) : ("month" as const),
    }
    const current = user.subscription
    // One plan at a time: subscribers switch in place or manage it in the portal.
    if (current && LIVE_SUBSCRIPTION.has(current.status)) {
      if (!customerId) throw new UserError(BILLING_MESSAGES.alreadySubscribed)
      const same =
        current.plan === input.plan && current.interval === input.interval
      if (same || current.status !== "active")
        return paddle(async () => ({
          kind: "portal",
          url: await portalUrl(customerId, current.id),
        }))
      return paddle(async () => {
        await verifyPrice(priceId, expected)
        try {
          await paddleRequest(
            "PATCH",
            `/subscriptions/${encodeURIComponent(current.id)}`,
            {
              items: [{ price_id: priceId, quantity: 1 }],
              proration_billing_mode: "prorated_immediately",
              on_payment_failure: "prevent_change",
            }
          )
        } catch (caught) {
          if (!(caught instanceof PaddleApiError)) throw caught
          console.error("[billing] plan change refused by Paddle", {
            status: caught.status,
            code: caught.code ?? "none",
          })
          throw new UserError(BILLING_MESSAGES.planChangeFailed)
        }
        return { kind: "changed", url: billingUrl("plan=changed") }
      })
    }
    return paddle(async () => {
      await verifyPrice(priceId, expected)
      const discount = await resolveCheckoutDiscount(
        userId,
        options.affiliateCode,
        input.interval
      )
      return createTransaction({
        priceId,
        ...(customerId ? { customerId } : {}),
        customData: {
          userId,
          kind: "subscription",
          plan: input.plan,
          interval: input.interval,
          ...(discount ? { affiliateCode: discount.code } : {}),
        },
        ...(discount ? { discountId: discount.discountId } : {}),
      })
    })
  }

  const priceId = packPriceId(input.pack)
  if (!priceId) throw notConfigured(BILLING_MESSAGES.packUnavailable)
  const pack = TOPUP_PACKS[input.pack]
  return paddle(async () => {
    await verifyPrice(priceId, { cents: Math.round(pack.priceUsd * 100) })
    const discount = await resolveCheckoutDiscount(
      userId,
      options.affiliateCode,
      "payment"
    )
    return createTransaction({
      priceId,
      ...(customerId ? { customerId } : {}),
      customData: {
        userId,
        kind: "topup",
        pack: input.pack,
        // For the record: the webhook grants by the plan when it is paid.
        credits: String(topupCredits(input.pack, user.plan)),
        plan: planFor(user.plan).id,
        ...(discount ? { affiliateCode: discount.code } : {}),
      },
      ...(discount ? { discountId: discount.discountId } : {}),
    })
  })
}

/** A customer portal URL (cancellation, payment method, invoices). */
export async function createPortalForUser(
  userId: string
): Promise<RedirectTarget> {
  if (!isPaddleConfigured()) throw notConfigured()
  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { paddleCustomerId: 1, subscription: 1 } }
  )
  if (!user) throw new UserError(BILLING_MESSAGES.signIn)
  const customerId = user.paddleCustomerId
  if (!customerId) throw new UserError(BILLING_MESSAGES.noBillingProfile)
  const subscriptionId =
    user.subscription && LIVE_SUBSCRIPTION.has(user.subscription.status)
      ? user.subscription.id
      : undefined
  return paddle(async () => ({
    kind: "portal",
    url: await portalUrl(customerId, subscriptionId),
  }))
}

export type { BillingInterval, PaidPlanId, TopupPackId }
