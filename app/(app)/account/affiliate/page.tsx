import { supportEmail } from "@/lib/support"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { ActionButton } from "@/components/admin/action-button"
import {
  Badge,
  EmptyState,
  formatDay,
  TableFrame,
  TD,
  TH,
} from "@/components/admin/admin-ui"
import { PayoutMethods } from "@/components/affiliates/payout-methods"
import { ShareLink } from "@/components/affiliates/share-link"
import { WithdrawForm } from "@/components/affiliates/withdraw-form"
import { LinkPill, Panel } from "@/components/billing/account-sections"
import { formatCents } from "@/lib/affiliates/format"
import { getAffiliateDashboard } from "@/lib/affiliates/reads"
import type { PayoutRequestStatus } from "@/lib/db/schemas"
import { cancelPayout } from "@/lib/payouts/actions"
import { refreshPendingMethods } from "@/lib/payouts/methods"
import { getViewer } from "@/lib/site/server"

export const metadata: Metadata = { title: "Affiliate" }

const PAYOUT_STATUS: Record<
  PayoutRequestStatus,
  { label: string; tone: "neutral" | "good" | "warn" | "bad" | "info" }
> = {
  pending_review: { label: "Awaiting review", tone: "warn" },
  approved: { label: "Approved", tone: "info" },
  processing: { label: "Sending", tone: "info" },
  paid: { label: "Paid", tone: "good" },
  failed: { label: "Failed, funds returned", tone: "bad" },
  canceled: { label: "Canceled", tone: "neutral" },
}

/**
 * /account/affiliate (decision 13.30): the affiliate's codes and share
 * links, referred customers (by alias only), earnings by status, balance,
 * payout methods, withdrawals and their history. Signed-in only; a user
 * without codes or earnings gets a 404.
 */
export default async function AffiliatePage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Faccount%2Faffiliate")
  // Back from a hosted onboarding: re-read the account before rendering.
  await refreshPendingMethods(viewer.id).catch(() => undefined)
  const dashboard = await getAffiliateDashboard(viewer.id)
  if (!dashboard) notFound()
  const { balance } = dashboard
  const busy = dashboard.payouts.some((payout) =>
    ["pending_review", "approved", "processing"].includes(payout.status)
  )

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
            Affiliate
          </h1>
          <p className="text-sm leading-5 text-muted-foreground">
            Share your code: buyers get a discount, and you earn a share of what
            they pay.
          </p>
        </div>
        <LinkPill href="/account">Account</LinkPill>
      </header>

      <Panel title="Your codes">
        {dashboard.codes.length === 0 ? (
          <EmptyState>You have no active codes.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-3">
            {dashboard.codes.map((code) => (
              <li
                key={code.id}
                className="flex flex-col gap-2 rounded-xl bg-white/[0.03] p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-semibold">
                    {code.code}
                  </span>
                  <Badge tone={code.active ? "good" : "neutral"}>
                    {code.active ? "Active" : "Inactive"}
                  </Badge>
                  <span className="text-[13px] leading-5 text-muted-foreground">
                    {code.discountPercent}% off for buyers ·{" "}
                    {code.commissionPercent}% to you · {code.windowMonths}{" "}
                    months · {code.customers} customer
                    {code.customers === 1 ? "" : "s"}
                  </span>
                </div>
                {code.active ? <ShareLink url={code.shareUrl} /> : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Balance">
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {[
            {
              label: "On hold",
              value: balance.pendingCents,
              detail: `${dashboard.holdDays}-day refund hold`,
            },
            {
              label: "Available",
              value: balance.availableCents,
              detail:
                balance.availableCents < 0
                  ? "Refunds reversed paid commission; nets against new earnings"
                  : "Ready to withdraw",
            },
            {
              label: "Being paid",
              value: balance.inFlightCents,
              detail: "Requested withdrawals",
            },
            {
              label: "Paid out",
              value: balance.paidCents,
              detail: "All time",
            },
          ].map((item) => (
            <div key={item.label} className="rounded-xl bg-white/[0.04] p-3">
              <dt className="text-[13px] leading-5 text-muted-foreground">
                {item.label}
              </dt>
              <dd className="text-lg leading-6 font-semibold tabular-nums">
                {formatCents(item.value)}
              </dd>
              <dd className="text-xs leading-4 text-muted-foreground">
                {item.detail}
              </dd>
            </div>
          ))}
        </dl>
        <WithdrawForm
          availableCents={balance.availableCents}
          minimumCents={dashboard.minWithdrawalCents}
          methods={dashboard.methods}
          busy={busy}
        />
      </Panel>

      <Panel title="Payout methods">
        <PayoutMethods
          methods={dashboard.methods}
          options={dashboard.options}
        />
      </Panel>

      <Panel title="Withdrawals">
        {dashboard.payouts.length === 0 ? (
          <EmptyState>No withdrawals yet.</EmptyState>
        ) : (
          <TableFrame>
            <thead>
              <tr>
                <th className={TH}>Requested</th>
                <th className={TH}>Amount</th>
                <th className={TH}>To</th>
                <th className={TH}>Status</th>
                <th className={TH}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {dashboard.payouts.map((payout) => (
                <tr key={payout.id}>
                  <td className={TD}>{formatDay(payout.requestedAt)}</td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(payout.amountCents)}
                  </td>
                  <td className={TD}>{payout.methodLabel}</td>
                  <td className={TD}>
                    <span className="flex flex-col gap-1">
                      <Badge tone={PAYOUT_STATUS[payout.status].tone}>
                        {PAYOUT_STATUS[payout.status].label}
                      </Badge>
                      {payout.failureReason || payout.reviewNote ? (
                        <span className="text-xs leading-4 text-muted-foreground">
                          {payout.failureReason ?? payout.reviewNote}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className={TD}>
                    {payout.status === "pending_review" ? (
                      <ActionButton
                        action={cancelPayout.bind(null, { id: payout.id })}
                        confirm="Cancel this withdrawal?"
                      >
                        Cancel
                      </ActionButton>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </Panel>

      <Panel title="Referred customers">
        {dashboard.referrals.length === 0 ? (
          <EmptyState>
            No customers yet. A customer counts from their first payment with
            your code.
          </EmptyState>
        ) : (
          <TableFrame>
            <thead>
              <tr>
                <th className={TH}>Customer</th>
                <th className={TH}>Code</th>
                <th className={TH}>First payment</th>
                <th className={TH}>Earning until</th>
                <th className={TH}>Your commission</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.referrals.map((referral) => (
                <tr key={`${referral.alias}-${referral.firstPaidAt}`}>
                  <td className={TD}>{referral.alias}</td>
                  <td className={`${TD} font-mono`}>{referral.code}</td>
                  <td className={TD}>{formatDay(referral.firstPaidAt)}</td>
                  <td className={TD}>
                    {formatDay(referral.windowEndsAt)}{" "}
                    {referral.open ? null : <Badge tone="neutral">Ended</Badge>}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(referral.commissionCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </Panel>

      <Panel title="Earnings">
        {dashboard.earnings.length === 0 ? (
          <EmptyState>No earnings yet.</EmptyState>
        ) : (
          <TableFrame>
            <thead>
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>Type</th>
                <th className={TH}>Amount</th>
                <th className={TH}>Status</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.earnings.map((entry) => (
                <tr key={entry.id}>
                  <td className={TD}>{formatDay(entry.at)}</td>
                  <td className={TD}>
                    {entry.kind === "commission"
                      ? `Commission${entry.code ? ` (${entry.code})` : ""}`
                      : entry.kind === "reversal"
                        ? "Refund reversal"
                        : "Adjustment"}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(entry.amountCents)}
                  </td>
                  <td className={TD}>
                    {entry.status === "pending" ? (
                      <Badge tone="warn">
                        On hold until {formatDay(entry.availableAt)}
                      </Badge>
                    ) : (
                      <Badge tone="good">Available</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </Panel>
      <p className="text-q-caption-sm-regular text-q-text-secondary">
        Questions about commissions or a payout? Contact{" "}
        <a className="underline" href={`mailto:${supportEmail()}`}>
          {supportEmail()}
        </a>
        .
      </p>
    </div>
  )
}
