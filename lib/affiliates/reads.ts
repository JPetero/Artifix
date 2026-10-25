import "server-only"

import { ObjectId } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import type { PayoutMethodId, PayoutRequestStatus } from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"
import { listMethods } from "@/lib/payouts/methods"
import { availableMethods, type MethodOption } from "@/lib/payouts/registry"

import { getAffiliateBalance, type AffiliateBalance } from "./balance"
import { checkCodeForBuyer, listCodesForAffiliate } from "./codes"
import { holdDays, minWithdrawalCents } from "./config"
import { customerAlias } from "./format"
import { getReferral } from "./payments"

/**
 * Server reads for the affiliate dashboard, the "Have a code?" bar and the
 * admin pages (decision 13.30). Plain, serializable shapes. Referred
 * customers are shown to affiliates only by an alias.
 */

export type CodeBarState = {
  applied: {
    code: string
    discountPercent: number
    windowMonths: number
  } | null
  referral: {
    code: string
    discountPercent: number
    windowEndsAt: string
    open: boolean
  } | null
  /** Why the applied code will not be used (own code, deactivated). */
  problem: string | null
}

export async function getCodeBarState(
  userId: string | null,
  appliedCode: string | null,
  now = new Date()
): Promise<CodeBarState> {
  const referral = userId ? await getReferral(userId) : null
  if (referral)
    return {
      applied: null,
      referral: {
        code: referral.code,
        discountPercent: referral.discountPercent,
        windowEndsAt: referral.windowEndsAt.toISOString(),
        open: referral.windowEndsAt > now,
      },
      problem: null,
    }
  if (!appliedCode) return { applied: null, referral: null, problem: null }
  const check = await checkCodeForBuyer(appliedCode, userId)
  if (!check.ok)
    return { applied: null, referral: null, problem: check.message }
  return {
    applied: {
      code: check.record.code,
      discountPercent: check.record.discountPercent,
      windowMonths: check.record.windowMonths,
    },
    referral: null,
    problem: null,
  }
}

export type DashboardCode = {
  id: string
  code: string
  active: boolean
  discountPercent: number
  commissionPercent: number
  windowMonths: number
  shareUrl: string
  customers: number
}

export type DashboardReferral = {
  alias: string
  code: string
  firstPaidAt: string
  windowEndsAt: string
  open: boolean
  commissionCents: number
}

export type DashboardEarning = {
  id: string
  at: string
  kind: "commission" | "reversal" | "adjustment"
  amountCents: number
  status: "pending" | "available"
  availableAt: string
  code: string | null
}

export type DashboardMethod = {
  id: string
  method: PayoutMethodId
  label: string
  status: "pending_onboarding" | "active" | "disabled"
  available: boolean
}

export type DashboardPayout = {
  id: string
  amountCents: number
  status: PayoutRequestStatus
  methodLabel: string
  requestedAt: string
  paidAt: string | null
  failureReason: string | null
  reviewNote: string | null
}

export type AffiliateDashboard = {
  codes: DashboardCode[]
  referrals: DashboardReferral[]
  earnings: DashboardEarning[]
  balance: AffiliateBalance
  methods: DashboardMethod[]
  options: MethodOption[]
  payouts: DashboardPayout[]
  minWithdrawalCents: number
  holdDays: number
}

/** The signed-in user's affiliate dashboard, or null when they are not an affiliate. */
export async function getAffiliateDashboard(
  userId: string,
  now = new Date()
): Promise<AffiliateDashboard | null> {
  const { affiliateEarnings, affiliateReferrals, payoutRequests } =
    await getCollections()
  const [codes, earningsCount] = await Promise.all([
    listCodesForAffiliate(userId),
    affiliateEarnings.countDocuments({ affiliateUserId: userId }, { limit: 1 }),
  ])
  if (codes.length === 0 && earningsCount === 0) return null
  const appUrl = getEnv().APP_URL
  const [referrals, earnings, balance, methods, payouts, byCustomer] =
    await Promise.all([
      affiliateReferrals
        .find({ affiliateUserId: userId })
        .sort({ firstPaidAt: -1 })
        .limit(100)
        .toArray(),
      affiliateEarnings
        .find({ affiliateUserId: userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray(),
      getAffiliateBalance(userId),
      listMethods(userId),
      payoutRequests
        .find({ userId })
        .sort({ requestedAt: -1 })
        .limit(25)
        .toArray(),
      affiliateEarnings
        .aggregate<{ _id: string; total: number }>([
          { $match: { affiliateUserId: userId } },
          {
            $group: { _id: "$customerUserId", total: { $sum: "$amountCents" } },
          },
        ])
        .toArray(),
    ])
  const options = availableMethods()
  const offered = new Set(options.map((option) => option.id))
  const customersByCode = new Map<string, number>()
  for (const referral of referrals)
    customersByCode.set(
      referral.code,
      (customersByCode.get(referral.code) ?? 0) + 1
    )
  return {
    codes: codes.map((code) => ({
      id: code._id.toHexString(),
      code: code.code,
      active: code.active,
      discountPercent: code.discountPercent,
      commissionPercent: code.commissionPercent,
      windowMonths: code.windowMonths,
      shareUrl: `${appUrl}/pricing?ref=${encodeURIComponent(code.code)}`,
      customers: customersByCode.get(code.code) ?? 0,
    })),
    referrals: referrals.map((referral) => ({
      alias: customerAlias(referral.customerUserId),
      code: referral.code,
      firstPaidAt: referral.firstPaidAt.toISOString(),
      windowEndsAt: referral.windowEndsAt.toISOString(),
      open: referral.windowEndsAt > now,
      commissionCents:
        byCustomer.find((row) => row._id === referral.customerUserId)?.total ??
        0,
    })),
    earnings: earnings.map((entry) => ({
      id: entry._id.toHexString(),
      at: entry.createdAt.toISOString(),
      kind: entry.kind,
      amountCents: entry.amountCents,
      status: entry.status,
      availableAt: entry.availableAt.toISOString(),
      code: entry.code ?? null,
    })),
    balance,
    methods: methods.map((method) => ({
      id: method._id.toHexString(),
      method: method.method,
      label: method.label,
      status: method.status,
      available: offered.has(method.method),
    })),
    options,
    payouts: payouts.map((payout) => ({
      id: payout._id.toHexString(),
      amountCents: payout.amountCents,
      status: payout.status,
      methodLabel: payout.methodLabel,
      requestedAt: payout.requestedAt.toISOString(),
      paidAt: payout.paidAt ? payout.paidAt.toISOString() : null,
      failureReason: payout.failureReason ?? null,
      reviewNote: payout.reviewNote ?? null,
    })),
    minWithdrawalCents: minWithdrawalCents(),
    holdDays: holdDays(),
  }
}

/** Whether the /account page should link to the affiliate dashboard. */
export async function isAffiliate(userId: string): Promise<boolean> {
  const { affiliateCodes, affiliateEarnings } = await getCollections()
  const [codes, earnings] = await Promise.all([
    affiliateCodes.countDocuments({ affiliateUserId: userId }, { limit: 1 }),
    affiliateEarnings.countDocuments({ affiliateUserId: userId }, { limit: 1 }),
  ])
  return codes + earnings > 0
}

// admin ------------------------------------------------------------------------

async function emailsFor(ids: string[]): Promise<Map<string, string>> {
  const { users } = await getCollections()
  const valid = [...new Set(ids)].filter((id) => ObjectId.isValid(id))
  const rows = await users
    .find(
      { _id: { $in: valid.map((id) => new ObjectId(id)) } },
      { projection: { email: 1 } }
    )
    .toArray()
  return new Map(rows.map((row) => [row._id.toHexString(), row.email]))
}

export type AdminCodeRow = {
  id: string
  code: string
  affiliateEmail: string
  affiliateUserId: string
  active: boolean
  discountPercent: number
  commissionPercent: number
  windowMonths: number
  maxRedemptions: number | null
  customers: number
  revenueCents: number
  commissionCents: number
  stripeSync: "pending" | "synced" | "failed"
  createdAt: string
}

export type AdminAffiliateRow = {
  userId: string
  email: string
  balance: AffiliateBalance
}

export async function getAdminAffiliates(): Promise<{
  codes: AdminCodeRow[]
  affiliates: AdminAffiliateRow[]
}> {
  const { affiliateCodes, affiliateEarnings } = await getCollections()
  const [codes, stats] = await Promise.all([
    affiliateCodes.find({}).sort({ createdAt: -1 }).limit(200).toArray(),
    affiliateEarnings
      .aggregate<{
        _id: string
        revenue: number
        commission: number
      }>([
        { $match: { code: { $exists: true } } },
        {
          $group: {
            _id: "$code",
            revenue: {
              $sum: {
                $cond: [{ $eq: ["$kind", "commission"] }, "$baseCents", 0],
              },
            },
            commission: { $sum: "$amountCents" },
          },
        },
      ])
      .toArray(),
  ])
  const affiliateIds = [...new Set(codes.map((code) => code.affiliateUserId))]
  const emails = await emailsFor(affiliateIds)
  const balances = await Promise.all(
    affiliateIds.map((id) => getAffiliateBalance(id))
  )
  return {
    codes: codes.map((code) => {
      const stat = stats.find((row) => row._id === code.code)
      return {
        id: code._id.toHexString(),
        code: code.code,
        affiliateEmail: emails.get(code.affiliateUserId) ?? "(deleted user)",
        affiliateUserId: code.affiliateUserId,
        active: code.active,
        discountPercent: code.discountPercent,
        commissionPercent: code.commissionPercent,
        windowMonths: code.windowMonths,
        maxRedemptions: code.maxRedemptions ?? null,
        customers: code.redemptions,
        revenueCents: stat?.revenue ?? 0,
        commissionCents: stat?.commission ?? 0,
        stripeSync: code.stripeSync,
        createdAt: code.createdAt.toISOString(),
      }
    }),
    affiliates: affiliateIds.map((id, index) => ({
      userId: id,
      email: emails.get(id) ?? "(deleted user)",
      balance: balances[index] as AffiliateBalance,
    })),
  }
}

export type AdminPayoutRow = {
  id: string
  userId: string
  email: string
  amountCents: number
  status: PayoutRequestStatus
  method: PayoutMethodId
  methodLabel: string
  requestedAt: string
  updatedAt: string
  providerRef: string | null
  providerStatus: string | null
  failureReason: string | null
  availableCents: number
}

export async function getAdminPayouts(): Promise<{
  review: AdminPayoutRow[]
  open: AdminPayoutRow[]
  recent: AdminPayoutRow[]
}> {
  const { payoutRequests } = await getCollections()
  const [review, open, recent] = await Promise.all([
    payoutRequests
      .find({ status: "pending_review" })
      .sort({ requestedAt: 1 })
      .limit(100)
      .toArray(),
    payoutRequests
      .find({ status: { $in: ["approved", "processing"] } })
      .sort({ updatedAt: 1 })
      .limit(100)
      .toArray(),
    payoutRequests
      .find({ status: { $in: ["paid", "failed", "canceled"] } })
      .sort({ updatedAt: -1 })
      .limit(50)
      .toArray(),
  ])
  const all = [...review, ...open, ...recent]
  const emails = await emailsFor(all.map((row) => row.userId))
  const reviewBalances = new Map<string, number>()
  for (const row of review)
    if (!reviewBalances.has(row.userId))
      reviewBalances.set(
        row.userId,
        (await getAffiliateBalance(row.userId)).availableCents
      )
  const map = (row: (typeof all)[number]): AdminPayoutRow => ({
    id: row._id.toHexString(),
    userId: row.userId,
    email: emails.get(row.userId) ?? "(deleted user)",
    amountCents: row.amountCents,
    status: row.status,
    method: row.method,
    methodLabel: row.methodLabel,
    requestedAt: row.requestedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    providerRef: row.providerRef ?? null,
    providerStatus: row.providerStatus ?? null,
    failureReason: row.failureReason ?? row.reviewNote ?? null,
    availableCents: reviewBalances.get(row.userId) ?? 0,
  })
  return {
    review: review.map(map),
    open: open.map(map),
    recent: recent.map(map),
  }
}
