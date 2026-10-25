import type { Metadata } from "next"
import Link from "next/link"

import { ActionButton } from "@/components/admin/action-button"
import {
  Badge,
  EmptyState,
  formatDay,
  PageHeader,
  Panel,
  TableFrame,
  TD,
  TH,
} from "@/components/admin/admin-ui"
import {
  CreateCodeForm,
  ReassignCodeForm,
} from "@/components/affiliates/admin-forms"
import { requireAdminPage } from "@/lib/admin/page-guard"
import {
  adminSetAffiliateCodeActive,
  adminSyncAffiliateCode,
} from "@/lib/affiliates/admin-actions"
import { formatCents } from "@/lib/affiliates/format"
import { getAdminAffiliates } from "@/lib/affiliates/reads"
import { isStripeConfigured } from "@/lib/billing/stripe"

export const metadata: Metadata = { title: "Affiliates · Admin" }

const SYNC_TONE = { synced: "good", pending: "warn", failed: "bad" } as const

/**
 * /admin/affiliates (decision 13.30): create codes and assign them to a
 * user by email, turn them on or off, reassign them, retry their Stripe
 * sync, and see each code's customers, revenue and commission, plus each
 * affiliate's balance.
 */
export default async function AdminAffiliatesPage() {
  await requireAdminPage()
  const { codes, affiliates } = await getAdminAffiliates()
  const stripe = isStripeConfigured()
  return (
    <>
      <PageHeader
        title="Affiliates"
        description="Codes give buyers 10% off and their affiliate 10% of the net paid, for 12 months from the buyer's first payment."
        action={
          <Link href="/admin/payouts" className="text-sm text-primary">
            Payout queue →
          </Link>
        }
      />
      <Panel title="New code">
        <CreateCodeForm />
        {!stripe ? (
          <p className="text-xs leading-4 text-muted-foreground">
            Stripe isn&apos;t configured: new codes wait as &quot;pending&quot;
            and sync to Stripe once a key is set.
          </p>
        ) : null}
      </Panel>
      <Panel title="Codes">
        {codes.length === 0 ? (
          <EmptyState>No codes yet.</EmptyState>
        ) : (
          <TableFrame>
            <thead>
              <tr>
                <th className={TH}>Code</th>
                <th className={TH}>Affiliate</th>
                <th className={TH}>Customers</th>
                <th className={TH}>Revenue (net)</th>
                <th className={TH}>Commission</th>
                <th className={TH}>Stripe</th>
                <th className={TH}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {codes.map((code) => (
                <tr key={code.id}>
                  <td className={TD}>
                    <span className="flex flex-col gap-1">
                      <span className="font-mono font-semibold">
                        {code.code}
                      </span>
                      <span className="text-xs leading-4 text-muted-foreground">
                        {code.discountPercent}% / {code.commissionPercent}% ·{" "}
                        {code.windowMonths} mo · {formatDay(code.createdAt)}
                      </span>
                      {code.active ? (
                        <Badge tone="good">Active</Badge>
                      ) : (
                        <Badge tone="neutral">Inactive</Badge>
                      )}
                    </span>
                  </td>
                  <td className={TD}>
                    <Link
                      href={`/admin/users/${code.affiliateUserId}`}
                      className="hover:underline"
                    >
                      {code.affiliateEmail}
                    </Link>
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {code.customers}
                    {code.maxRedemptions ? ` / ${code.maxRedemptions}` : ""}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(code.revenueCents)}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(code.commissionCents)}
                  </td>
                  <td className={TD}>
                    <Badge tone={SYNC_TONE[code.stripeSync]}>
                      {code.stripeSync}
                    </Badge>
                  </td>
                  <td className={TD}>
                    <span className="flex flex-wrap gap-2">
                      <ActionButton
                        action={adminSetAffiliateCodeActive.bind(null, {
                          id: code.id,
                          active: !code.active,
                        })}
                        confirm={
                          code.active
                            ? "Stop new customers using this code? Existing referrals keep their 12 months."
                            : undefined
                        }
                      >
                        {code.active ? "Deactivate" : "Activate"}
                      </ActionButton>
                      <ReassignCodeForm id={code.id} />
                      {stripe && code.stripeSync !== "synced" ? (
                        <ActionButton
                          action={adminSyncAffiliateCode.bind(null, {
                            id: code.id,
                          })}
                        >
                          Sync to Stripe
                        </ActionButton>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </Panel>
      <Panel title="Affiliate balances">
        {affiliates.length === 0 ? (
          <EmptyState>No affiliates yet.</EmptyState>
        ) : (
          <TableFrame>
            <thead>
              <tr>
                <th className={TH}>Affiliate</th>
                <th className={TH}>On hold</th>
                <th className={TH}>Available</th>
                <th className={TH}>Being paid</th>
                <th className={TH}>Paid out</th>
              </tr>
            </thead>
            <tbody>
              {affiliates.map((row) => (
                <tr key={row.userId}>
                  <td className={TD}>{row.email}</td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(row.balance.pendingCents)}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(row.balance.availableCents)}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(row.balance.inFlightCents)}
                  </td>
                  <td className={`${TD} tabular-nums`}>
                    {formatCents(row.balance.paidCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </Panel>
    </>
  )
}
