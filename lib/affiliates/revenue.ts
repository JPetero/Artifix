import "server-only"

import { getCollections } from "@/lib/db/collections"
import { getEnv } from "@/lib/env"
import { isPayoutProviderConfigured } from "@/lib/payouts/config"

/**
 * The admin revenue view (decision 13.30), from what the Stripe webhook
 * stored: `billing_payments` (every paid invoice and top-up since the
 * affiliate release), the commission ledger and the paid withdrawals. The
 * money itself stays in Stripe and pays out to the owner's bank; this is a
 * report, not a second wallet. Amounts are USD cents, ex tax.
 */

export type RevenueRow = {
  /** "2026-10" (UTC). */
  period: string
  payments: number
  grossCents: number
  discountCents: number
  refundCents: number
  netCents: number
  commissionAccruedCents: number
  commissionPaidCents: number
  /** net − refunds − commissions accrued. */
  platformCents: number
}

export type RevenueReport = {
  rows: RevenueRow[]
  totals: RevenueRow
  /** Commissions earned but not yet paid out (pending + available, net of reversals). */
  commissionOwedCents: number
  since: string
  stripeLinks: { label: string; href: string }[]
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
}

function emptyRow(period: string): RevenueRow {
  return {
    period,
    payments: 0,
    grossCents: 0,
    discountCents: 0,
    refundCents: 0,
    netCents: 0,
    commissionAccruedCents: 0,
    commissionPaidCents: 0,
    platformCents: 0,
  }
}

export function stripeDashboardLinks(): { label: string; href: string }[] {
  const key = getEnv().STRIPE_SECRET_KEY ?? ""
  const base = key.startsWith("sk_live_")
    ? "https://dashboard.stripe.com"
    : "https://dashboard.stripe.com/test"
  const links = [
    { label: "Payments", href: `${base}/payments` },
    { label: "Balance", href: `${base}/balance/overview` },
    { label: "Payouts to your bank", href: `${base}/payouts` },
    { label: "Subscriptions", href: `${base}/subscriptions` },
    { label: "Coupons and promotion codes", href: `${base}/coupons` },
  ]
  if (isPayoutProviderConfigured("stripe_connect"))
    links.push({
      label: "Connected accounts",
      href: `${base}/connect/accounts/overview`,
    })
  return links
}

export async function getRevenueReport(
  months = 12,
  now = new Date()
): Promise<RevenueReport> {
  const since = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1)
  )
  const { affiliateEarnings, billingPayments, payoutRequests } =
    await getCollections()
  const [payments, earnings, paid, owed] = await Promise.all([
    billingPayments
      .find({ paidAt: { $gte: since }, currency: "usd" })
      .project<{
        paidAt: Date
        grossCents: number
        discountCents: number
        refundedCents: number
        paidCents: number
        netCents: number
      }>({
        paidAt: 1,
        grossCents: 1,
        discountCents: 1,
        refundedCents: 1,
        paidCents: 1,
        netCents: 1,
      })
      .toArray(),
    affiliateEarnings
      .find({ createdAt: { $gte: since } })
      .project<{ createdAt: Date; amountCents: number }>({
        createdAt: 1,
        amountCents: 1,
      })
      .toArray(),
    payoutRequests
      .find({ status: "paid", paidAt: { $gte: since } })
      .project<{ paidAt: Date; amountCents: number }>({
        paidAt: 1,
        amountCents: 1,
      })
      .toArray(),
    Promise.all([
      affiliateEarnings
        .aggregate<{ total: number }>([
          { $group: { _id: null, total: { $sum: "$amountCents" } } },
        ])
        .toArray(),
      payoutRequests
        .aggregate<{ total: number }>([
          { $match: { status: "paid" } },
          { $group: { _id: null, total: { $sum: "$amountCents" } } },
        ])
        .toArray(),
    ]),
  ])
  const rows = new Map<string, RevenueRow>()
  for (let index = 0; index < months; index += 1) {
    const date = new Date(
      Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + index, 1)
    )
    rows.set(monthKey(date), emptyRow(monthKey(date)))
  }
  const row = (date: Date) => rows.get(monthKey(date))
  for (const payment of payments) {
    const target = row(payment.paidAt)
    if (!target) continue
    target.payments += 1
    target.grossCents += payment.grossCents
    target.discountCents += payment.discountCents
    target.netCents += payment.netCents
    // Refunds include tax; count the ex-tax share against net revenue.
    target.refundCents +=
      payment.paidCents > 0
        ? Math.round(
            (payment.refundedCents * payment.netCents) / payment.paidCents
          )
        : 0
  }
  for (const entry of earnings) {
    const target = row(entry.createdAt)
    if (target) target.commissionAccruedCents += entry.amountCents
  }
  for (const payout of paid) {
    const target = row(payout.paidAt)
    if (target) target.commissionPaidCents += payout.amountCents
  }
  const totals = emptyRow("total")
  for (const item of rows.values()) {
    item.platformCents =
      item.netCents - item.refundCents - item.commissionAccruedCents
    for (const key of [
      "payments",
      "grossCents",
      "discountCents",
      "refundCents",
      "netCents",
      "commissionAccruedCents",
      "commissionPaidCents",
      "platformCents",
    ] as const)
      totals[key] += item[key]
  }
  const [earned, withdrawn] = owed
  return {
    rows: [...rows.values()].reverse(),
    totals,
    commissionOwedCents: (earned[0]?.total ?? 0) - (withdrawn[0]?.total ?? 0),
    since: since.toISOString(),
    stripeLinks: stripeDashboardLinks(),
  }
}
