import type { Metadata } from "next"
import { ArrowUpRight } from "lucide-react"

import {
  formatDay,
  hrefWith,
  one,
  PageHeader,
  Panel,
  PILL,
  StatCard,
  TableFrame,
  TD,
  TH,
  type SearchParams,
} from "@/components/admin/admin-ui"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { formatCents } from "@/lib/affiliates/format"
import { getRevenueReport } from "@/lib/affiliates/revenue"

export const metadata: Metadata = { title: "Revenue · Admin" }

const PERIODS = [3, 6, 12, 24] as const

/**
 * /admin/revenue (decision 13.30): monthly totals from the payments the
 * Paddle webhook stored (gross, discounts, refunds, net), the affiliate
 * commissions accrued and paid, and what the platform keeps; a link into
 * the Paddle dashboard, where the money itself is (Paddle, the merchant of
 * record, pays out to the owner's bank from there).
 */
export default async function AdminRevenuePage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  await requireAdminPage()
  const requested = Number(one((await searchParams).months))
  const months = PERIODS.find((value) => value === requested) ?? 12
  const report = await getRevenueReport(months)
  const { totals } = report
  return (
    <>
      <PageHeader
        title="Revenue"
        description={`Payments recorded since ${formatDay(report.since)} (USD, ex tax). Paddle holds the funds and pays them out to your bank.`}
      />
      <nav aria-label="Period" className="flex flex-wrap gap-2">
        {PERIODS.map((value) => (
          <a
            key={value}
            href={hrefWith("/admin/revenue", { months: String(value) })}
            aria-current={value === months ? "page" : undefined}
            className={`${PILL} aria-[current=page]:bg-white/15`}
          >
            {value} months
          </a>
        ))}
      </nav>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="Gross (before discounts)"
          value={formatCents(totals.grossCents)}
          detail={`${totals.payments} payment${totals.payments === 1 ? "" : "s"}`}
        />
        <StatCard
          label="Discounts and refunds"
          value={formatCents(totals.discountCents + totals.refundCents)}
          detail={`${formatCents(totals.discountCents)} discounts · ${formatCents(totals.refundCents)} refunds`}
        />
        <StatCard
          label="Affiliate commissions"
          value={formatCents(totals.commissionAccruedCents)}
          detail={`${formatCents(totals.commissionPaidCents)} paid · ${formatCents(report.commissionOwedCents)} owed now`}
        />
        <StatCard
          label="Platform net"
          value={formatCents(totals.platformCents)}
          detail="Net paid − refunds − commissions"
        />
      </div>
      <Panel title="By month">
        <TableFrame>
          <thead>
            <tr>
              <th className={TH}>Month</th>
              <th className={TH}>Payments</th>
              <th className={TH}>Gross</th>
              <th className={TH}>Discounts</th>
              <th className={TH}>Net paid</th>
              <th className={TH}>Refunds</th>
              <th className={TH}>Commission accrued</th>
              <th className={TH}>Commission paid</th>
              <th className={TH}>Platform net</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.period}>
                <td className={TD}>{row.period}</td>
                <td className={`${TD} tabular-nums`}>{row.payments}</td>
                <td className={`${TD} tabular-nums`}>
                  {formatCents(row.grossCents)}
                </td>
                <td className={`${TD} tabular-nums`}>
                  {formatCents(row.discountCents)}
                </td>
                <td className={`${TD} tabular-nums`}>
                  {formatCents(row.netCents)}
                </td>
                <td className={`${TD} tabular-nums`}>
                  {formatCents(row.refundCents)}
                </td>
                <td className={`${TD} tabular-nums`}>
                  {formatCents(row.commissionAccruedCents)}
                </td>
                <td className={`${TD} tabular-nums`}>
                  {formatCents(row.commissionPaidCents)}
                </td>
                <td className={`${TD} font-semibold tabular-nums`}>
                  {formatCents(row.platformCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
        <p className="text-xs leading-4 text-muted-foreground">
          Refunds count in the month of the payment they refund. Payments from
          before the affiliate release are not in this table; Paddle has them.
          At the provisional prices a referred sale gives up 19% of list (10%
          off, then 10% of the rest), more than the full-use margin of every
          annual plan (Ultra 11.7%, Plus 13.9%, Starter 16.7%), so those sales
          lose money.
        </p>
      </Panel>
      <Panel title="Paddle dashboard">
        <ul className="flex flex-wrap gap-2">
          {report.dashboardLinks.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                target="_blank"
                rel="noreferrer"
                className={PILL}
              >
                {link.label}
                <ArrowUpRight aria-hidden className="size-4" />
              </a>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}
