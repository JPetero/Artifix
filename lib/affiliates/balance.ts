import "server-only"

import type { ClientSession } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import type { PayoutRequestStatus } from "@/lib/db/schemas"

/**
 * An affiliate's balance in USD cents (decision 13.30), computed from the
 * commission ledger and the withdrawals:
 *
 * - pending: commissions still in the refund hold;
 * - earned: commissions released from the hold (net of reversals);
 * - inFlight: withdrawals requested, approved or being paid;
 * - paid: withdrawals paid out;
 * - available = earned − inFlight − paid. It can go below zero when a
 *   refund reverses a commission that was already withdrawn; later
 *   earnings net it out.
 */
export type AffiliateBalance = {
  pendingCents: number
  earnedCents: number
  inFlightCents: number
  paidCents: number
  availableCents: number
}

export const IN_FLIGHT: readonly PayoutRequestStatus[] = [
  "pending_review",
  "approved",
  "processing",
]

export async function getAffiliateBalance(
  userId: string,
  session?: ClientSession
): Promise<AffiliateBalance> {
  const { affiliateEarnings, payoutRequests } = await getCollections()
  const [earnings, payouts] = await Promise.all([
    affiliateEarnings
      .aggregate<{ _id: string; total: number }>(
        [
          { $match: { affiliateUserId: userId } },
          { $group: { _id: "$status", total: { $sum: "$amountCents" } } },
        ],
        { session }
      )
      .toArray(),
    payoutRequests
      .aggregate<{ _id: string; total: number }>(
        [
          {
            $match: {
              userId,
              status: { $in: [...IN_FLIGHT, "paid"] },
            },
          },
          { $group: { _id: "$status", total: { $sum: "$amountCents" } } },
        ],
        { session }
      )
      .toArray(),
  ])
  const byStatus = (rows: { _id: string; total: number }[], key: string) =>
    rows.find((row) => row._id === key)?.total ?? 0
  const pendingCents = byStatus(earnings, "pending")
  const earnedCents = byStatus(earnings, "available")
  const paidCents = byStatus(payouts, "paid")
  const inFlightCents = IN_FLIGHT.reduce(
    (total, status) => total + byStatus(payouts, status),
    0
  )
  return {
    pendingCents,
    earnedCents,
    inFlightCents,
    paidCents,
    availableCents: earnedCents - inFlightCents - paidCents,
  }
}
