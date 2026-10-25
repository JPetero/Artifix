import "server-only"

import { paddleRequest } from "@/lib/billing/paddle"

/**
 * Affiliate discounts in Paddle (decisions 13.30, 13.39). Discounts are
 * shared: one per percentage and duration, found by our own code
 * (`ARTIFIXAFF10M12`) and created on first use. They are not enabled for
 * checkout, so a customer can never type them: our checkout attaches one by
 * id to the transaction it creates, after checking the affiliate code
 * (self-referral, active, limit). The code itself travels in `custom_data`.
 *
 * Paddle counts a recurring discount's `maximum_recurring_intervals` in
 * billing periods, starting with the first transaction. So "10% off for 12
 * months" is 12 intervals on a monthly plan and 1 on an annual plan (the
 * first year), and a one-time pack gets a non-recurring discount.
 */

export type DiscountTerm =
  | { kind: "monthly"; months: number }
  | { kind: "annual"; months: number }
  | { kind: "once" }

type PaddleDiscount = { id: string; code: string | null; status: string }

const known = new Map<string, string>()

function intervalsFor(term: DiscountTerm): number | null {
  if (term.kind === "once") return null
  const months = Math.max(1, Math.floor(term.months))
  return term.kind === "monthly" ? months : Math.ceil(months / 12)
}

/** Our code for a shared discount: letters and digits, at most 32 characters. */
export function discountCode(percent: number, term: DiscountTerm): string {
  const intervals = intervalsFor(term)
  if (intervals === null) return `ARTIFIXAFF${percent}ONCE`
  return `ARTIFIXAFF${percent}${term.kind === "monthly" ? "M" : "Y"}${intervals}`
}

async function findByCode(code: string): Promise<string | undefined> {
  const list = await paddleRequest<PaddleDiscount[]>(
    "GET",
    `/discounts?code=${encodeURIComponent(code)}&status=active`
  )
  return list.find((discount) => discount.code?.toUpperCase() === code)?.id
}

/** The shared Paddle discount id for `percent` off over `term`, created on first use. */
export async function ensureDiscount(
  percent: number,
  term: DiscountTerm
): Promise<string> {
  const code = discountCode(percent, term)
  const cached = known.get(code)
  if (cached) return cached
  let id = await findByCode(code)
  if (!id) {
    const intervals = intervalsFor(term)
    try {
      const created = await paddleRequest<PaddleDiscount>(
        "POST",
        "/discounts",
        {
          description:
            intervals === null
              ? `Affiliate ${percent}% off (one-time)`
              : `Affiliate ${percent}% off (${intervals} ${term.kind === "monthly" ? "monthly" : "annual"} billing periods)`,
          type: "percentage",
          amount: String(percent),
          enabled_for_checkout: false,
          code,
          recur: intervals !== null,
          maximum_recurring_intervals: intervals,
          custom_data: { artifix: "affiliate" },
        }
      )
      id = created.id
    } catch (caught) {
      // Created by a concurrent request: use that one.
      id = await findByCode(code)
      if (!id) throw caught
    }
  }
  known.set(code, id)
  return id
}

/** Tests: forget the discounts seen so far. */
export function resetKnownDiscounts(): void {
  known.clear()
}
