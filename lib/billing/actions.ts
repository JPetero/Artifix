"use server"

import { readAppliedCode } from "@/lib/affiliates/cookie"
import { getCurrentUserId } from "@/lib/auth/current-user"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { LIBRARY_UNAVAILABLE, runAction } from "@/lib/studio/server-db"

import {
  createCheckoutForUser,
  createPortalForUser,
  type CheckoutInput,
  type RedirectTarget,
} from "./checkout"
import { getBillingAccount, getOffers } from "./account"
import { BILLING_MESSAGES } from "./errors"
import type { PlanId, TopupPackId } from "./plans"

/**
 * Billing server actions (brief §8). Each resolves the session user itself;
 * the browser only names a plan and interval or a pack, never an amount.
 * They answer with where the browser goes next: a Paddle transaction to
 * open with Paddle.js, the customer portal, or (an active subscriber who
 * switched plans) this page again. Without Paddle keys they answer "Billing
 * isn't configured" with the code BILLING_NOT_CONFIGURED.
 */

export type { CheckoutInput, RedirectTarget } from "./checkout"

/** Checkout and portal sessions per user per minute (each one calls Paddle). */
const BILLING_RATE_LIMIT: RateLimitRule = {
  scope: "billing:session",
  limit: 10,
  windowMs: 60_000,
}

async function requireBillingUser(): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(BILLING_MESSAGES.signIn)
  if (!isDatabaseConfigured()) throw new UserError(LIBRARY_UNAVAILABLE)
  const limit = await consumeRateLimit(BILLING_RATE_LIMIT, userId)
  if (!limit.allowed)
    throw new UserError("Too many attempts. Wait a minute and try again.")
  return userId
}

/** Starts a Paddle checkout for a plan ({ kind: "subscription", plan, interval }) or a credit pack ({ kind: "topup", pack }). */
export async function startCheckout(
  input: CheckoutInput
): Promise<ActionResult<RedirectTarget>> {
  return runAction("billing", async () =>
    createCheckoutForUser(await requireBillingUser(), input, {
      // The code applied on /pricing or /account/billing (decision 13.30).
      affiliateCode: await readAppliedCode(),
    })
  )
}

/** Opens the Paddle customer portal for the signed-in user. */
export async function openBillingPortal(): Promise<
  ActionResult<RedirectTarget>
> {
  return runAction("billing", async () =>
    createPortalForUser(await requireBillingUser())
  )
}

export type UpgradeOptions = {
  plan: PlanId
  balance: number
  packs: Record<TopupPackId, boolean>
  billingEnabled: boolean
}

/** What the upgrade modal shows: the user's plan, balance and the packs on sale. */
export async function getUpgradeOptions(): Promise<
  ActionResult<UpgradeOptions>
> {
  return runAction("billing", async () => {
    const userId = await getCurrentUserId()
    if (!userId) throw new UserError(BILLING_MESSAGES.signIn)
    const [account, offers] = await Promise.all([
      getBillingAccount(userId),
      Promise.resolve(getOffers()),
    ])
    if (!account) throw new UserError(BILLING_MESSAGES.signIn)
    return {
      plan: account.plan,
      balance: account.credits.total,
      packs: offers.packs,
      billingEnabled: offers.billingEnabled,
    }
  })
}
