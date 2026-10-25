import "server-only"

import { randomBytes } from "node:crypto"

import type { WithId } from "mongodb"
import type Stripe from "stripe"

import { getStripe, isStripeConfigured } from "@/lib/billing/stripe"
import { getCollections } from "@/lib/db/collections"
import type { AffiliateCodeDocument } from "@/lib/db/schemas"

/**
 * The Stripe side of affiliate codes (decision 13.30). Coupons are shared:
 * one per discount and duration, with our own ids
 * (`artifix-aff-10-12m`), created on first use. Each affiliate code gets
 * one Promotion Code on its coupon, created when the code is created (or
 * by the cron while Stripe is unconfigured or failing). The promotion
 * code's customer-facing string is random, so it can only be applied by
 * our checkout (which checks self-referral), never typed into Stripe's page.
 */

export type AffiliateCodeRecord = WithId<AffiliateCodeDocument>

const knownCoupons = new Set<string>()

export function couponId(percent: number, months: number): string {
  return `artifix-aff-${percent}-${months}m`
}

function isMissing(caught: unknown): boolean {
  const error = caught as { statusCode?: unknown; code?: unknown }
  return error?.statusCode === 404 || error?.code === "resource_missing"
}

/** The shared coupon for `percent` off over `months` (repeating), created on first use. */
export async function ensureCoupon(
  stripe: Stripe,
  percent: number,
  months: number
): Promise<string> {
  const id = couponId(percent, months)
  if (knownCoupons.has(id)) return id
  try {
    await stripe.coupons.retrieve(id)
  } catch (caught) {
    if (!isMissing(caught)) throw caught
    try {
      await stripe.coupons.create(
        {
          id,
          percent_off: percent,
          duration: "repeating",
          duration_in_months: months,
          name: `Affiliate ${percent}% off (${months} months)`,
          metadata: { artifix: "affiliate" },
        },
        { idempotencyKey: `coupon-${id}` }
      )
    } catch (created) {
      // Created by a concurrent request: fine.
      const code = (created as { code?: unknown }).code
      if (code !== "resource_already_exists") throw created
    }
  }
  knownCoupons.add(id)
  return id
}

/** A random customer-facing string (Stripe allows letters and digits). */
function hiddenPromotionString(code: string): string {
  const random = randomBytes(8).toString("hex").toUpperCase()
  return `${code.replace(/[^A-Z0-9]/g, "")}X${random}`
}

/**
 * Creates the code's Stripe coupon and promotion code if missing. Returns
 * the updated record; without Stripe the record stays "pending".
 */
export async function syncCodeToStripe(
  record: AffiliateCodeRecord
): Promise<AffiliateCodeRecord> {
  if (record.stripePromotionCodeId && record.stripeSync === "synced")
    return record
  if (!isStripeConfigured()) return record
  const { affiliateCodes } = await getCollections()
  try {
    const stripe = getStripe()
    const coupon = await ensureCoupon(
      stripe,
      record.discountPercent,
      record.windowMonths
    )
    const promotion = await stripe.promotionCodes.create(
      {
        promotion: { type: "coupon", coupon },
        code: hiddenPromotionString(record.code),
        active: record.active,
        metadata: {
          affiliateCode: record.code,
          affiliateUserId: record.affiliateUserId,
        },
      },
      // The record id makes a retry return the same promotion code.
      { idempotencyKey: `affiliate-promo-${record._id.toHexString()}` }
    )
    const set = {
      stripeSync: "synced" as const,
      stripeCouponId: coupon,
      stripePromotionCodeId: promotion.id,
      updatedAt: new Date(),
    }
    await affiliateCodes.updateOne(
      { _id: record._id },
      { $set: set, $unset: { stripeError: "" } }
    )
    return { ...record, ...set, stripeError: undefined }
  } catch (caught) {
    const name = caught instanceof Error ? caught.name : typeof caught
    console.error("[affiliates] Stripe sync failed", {
      code: record.code,
      name,
    })
    await affiliateCodes.updateOne(
      { _id: record._id },
      {
        $set: {
          stripeSync: "failed",
          stripeError: name,
          updatedAt: new Date(),
        },
      }
    )
    return { ...record, stripeSync: "failed", stripeError: name }
  }
}

/** Mirrors `active` onto the Stripe promotion code (best effort). */
export async function syncPromotionActive(
  record: AffiliateCodeRecord,
  active: boolean
): Promise<void> {
  if (!record.stripePromotionCodeId || !isStripeConfigured()) return
  try {
    await getStripe().promotionCodes.update(record.stripePromotionCodeId, {
      active,
    })
  } catch (caught) {
    console.error("[affiliates] could not update the promotion code", {
      code: record.code,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
  }
}

/** The cron's retry: syncs codes that are still pending or failed. */
export async function syncPendingCodes(limit = 20): Promise<number> {
  if (!isStripeConfigured()) return 0
  const { affiliateCodes } = await getCollections()
  const pending = await affiliateCodes
    .find({ stripeSync: { $in: ["pending", "failed"] }, active: true })
    .sort({ updatedAt: 1 })
    .limit(limit)
    .toArray()
  let synced = 0
  for (const record of pending) {
    const after = await syncCodeToStripe(record)
    if (after.stripeSync === "synced") synced += 1
  }
  return synced
}
