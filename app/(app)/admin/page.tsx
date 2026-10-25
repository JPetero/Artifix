import type { Metadata } from "next"
import Link from "next/link"

import {
  formatDateTime,
  formatNumber,
  PageHeader,
  Panel,
  StatCard,
} from "@/components/admin/admin-ui"
import { redirect } from "next/navigation"

import { getStaff } from "@/lib/admin/guard"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { getAdminOverview } from "@/lib/admin/reads"
import { GENERATION_STATUSES } from "@/lib/db/schemas"

export const metadata: Metadata = { title: "Admin" }

const STATUS_LABELS: Record<(typeof GENERATION_STATUSES)[number], string> = {
  pending_submit: "Submitting",
  queued: "Queued",
  in_progress: "Running",
  completed: "Completed",
  failed: "Failed",
  nsfw: "Blocked",
  canceled: "Canceled",
}

/** /admin: today's numbers and the way into each section. */
export default async function AdminOverviewPage() {
  // Support starts at the user list (decision 13.37).
  if ((await getStaff())?.role === "support") redirect("/admin/users")
  await requireAdminPage()
  const overview = await getAdminOverview()
  return (
    <>
      <PageHeader
        title="Admin"
        description={`Today counts from ${formatDateTime(overview.since)}.`}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="Users"
          value={formatNumber(overview.users)}
          detail={
            overview.flaggedAccounts > 0
              ? `${overview.flaggedAccounts} flagged for billing review`
              : "None flagged for billing review"
          }
          href={
            overview.flaggedAccounts > 0
              ? "/admin/users?flagged=1"
              : "/admin/users"
          }
        />
        <StatCard
          label="Generations today"
          value={formatNumber(overview.generationsTodayTotal)}
          detail={`${overview.generationsToday.failed} failed · ${overview.generationsToday.nsfw} blocked`}
          href="/admin/generations"
        />
        <StatCard
          label="Open reports"
          value={formatNumber(overview.openReports)}
          detail="Community moderation queue"
          href="/admin/moderation"
        />
        <StatCard
          label="Admin-waived list cost today"
          value={`${formatNumber(overview.waivedListCostToday)} cr`}
          detail={`${overview.waivedRunsToday} free admin runs`}
          href="/admin/generations"
        />
      </div>
      <Panel title="Generations today by status">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {GENERATION_STATUSES.map((status) => (
            <li key={status}>
              <Link
                href={`/admin/generations?status=${status}`}
                className="flex flex-col rounded-xl bg-white/[0.04] p-3 hover:bg-white/[0.07]"
              >
                <span className="text-[13px] leading-5 text-muted-foreground">
                  {STATUS_LABELS[status]}
                </span>
                <span className="text-lg leading-6 font-semibold tabular-nums">
                  {formatNumber(overview.generationsToday[status])}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <StatCard
          label="Models"
          value="Pricing"
          detail="Toggle models and override prices"
          href="/admin/models"
        />
        <StatCard
          label="Presets"
          value="Effects"
          detail="Create and edit effect presets"
          href="/admin/presets"
        />
        <StatCard
          label="Users"
          value="Credits"
          detail="Search accounts and adjust credits"
          href="/admin/users"
        />
      </div>
    </>
  )
}
