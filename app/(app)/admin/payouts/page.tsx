import type { Metadata } from "next"

import { ActionButton } from "@/components/admin/action-button"
import {
  Badge,
  EmptyState,
  formatDateTime,
  PageHeader,
  Panel,
  TableFrame,
  TD,
  TH,
} from "@/components/admin/admin-ui"
import { RejectPayoutForm } from "@/components/affiliates/admin-forms"
import { requireAdminPage } from "@/lib/admin/page-guard"
import {
  adminApprovePayout,
  adminSyncPayout,
} from "@/lib/affiliates/admin-actions"
import { formatCents } from "@/lib/affiliates/format"
import { getAdminPayouts, type AdminPayoutRow } from "@/lib/affiliates/reads"

export const metadata: Metadata = { title: "Payouts · Admin" }

const TONE = {
  pending_review: "warn",
  approved: "info",
  processing: "info",
  paid: "good",
  failed: "bad",
  canceled: "neutral",
} as const

function Rows({
  rows,
  actions,
}: {
  rows: AdminPayoutRow[]
  actions: (row: AdminPayoutRow) => React.ReactNode
}) {
  return (
    <TableFrame>
      <thead>
        <tr>
          <th className={TH}>Requested</th>
          <th className={TH}>Affiliate</th>
          <th className={TH}>Amount</th>
          <th className={TH}>Method</th>
          <th className={TH}>Status</th>
          <th className={TH}>Actions</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className={TD}>{formatDateTime(row.requestedAt)}</td>
            <td className={TD}>{row.email}</td>
            <td className={`${TD} tabular-nums`}>
              {formatCents(row.amountCents)}
            </td>
            <td className={TD}>
              <span className="flex flex-col">
                {row.methodLabel}
                {row.providerRef ? (
                  <span className="font-mono text-xs leading-4 text-muted-foreground">
                    {row.providerRef}
                  </span>
                ) : null}
              </span>
            </td>
            <td className={TD}>
              <span className="flex flex-col gap-1">
                <Badge tone={TONE[row.status]}>
                  {row.status.replace("_", " ")}
                </Badge>
                {row.providerStatus ? (
                  <span className="text-xs leading-4 text-muted-foreground">
                    {row.providerStatus}
                  </span>
                ) : null}
                {row.failureReason ? (
                  <span className="text-xs leading-4 text-muted-foreground">
                    {row.failureReason}
                  </span>
                ) : null}
              </span>
            </td>
            <td className={TD}>{actions(row)}</td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  )
}

/**
 * /admin/payouts (decision 13.30): withdrawals awaiting review (approve
 * sends the payout through the provider at once; decline returns the
 * funds), payouts in flight with a status check, and recent history.
 */
export default async function AdminPayoutsPage() {
  await requireAdminPage()
  const { review, open, recent } = await getAdminPayouts()
  return (
    <>
      <PageHeader
        title="Payouts"
        description="Affiliate withdrawals. Nothing is sent before an admin approves it."
      />
      <Panel title="Awaiting review">
        {review.length === 0 ? (
          <EmptyState>No withdrawals to review.</EmptyState>
        ) : (
          <Rows
            rows={review}
            actions={(row) => (
              <span className="flex flex-col gap-2">
                <span className="text-xs leading-4 text-muted-foreground">
                  Balance after: {formatCents(row.availableCents)}
                </span>
                <span className="flex flex-wrap gap-2">
                  <ActionButton
                    primary
                    action={adminApprovePayout.bind(null, { id: row.id })}
                    confirm={`Send ${formatCents(row.amountCents)} to ${row.methodLabel}?`}
                    pendingLabel="Sending…"
                  >
                    Approve and send
                  </ActionButton>
                  <RejectPayoutForm id={row.id} />
                </span>
              </span>
            )}
          />
        )}
      </Panel>
      <Panel title="In flight">
        {open.length === 0 ? (
          <EmptyState>Nothing is being paid right now.</EmptyState>
        ) : (
          <Rows
            rows={open}
            actions={(row) => (
              <ActionButton
                action={adminSyncPayout.bind(null, { id: row.id })}
                pendingLabel="Checking…"
              >
                Check status
              </ActionButton>
            )}
          />
        )}
      </Panel>
      <Panel title="Recent">
        {recent.length === 0 ? (
          <EmptyState>No finished withdrawals yet.</EmptyState>
        ) : (
          <Rows rows={recent} actions={() => null} />
        )}
      </Panel>
    </>
  )
}
