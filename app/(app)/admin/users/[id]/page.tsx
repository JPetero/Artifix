import { randomUUID } from "node:crypto"

import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ActionButton } from "@/components/admin/action-button"
import { AdjustCreditsForm } from "@/components/admin/adjust-credits-form"
import {
  Badge,
  EmptyState,
  formatDateTime,
  formatDay,
  formatNumber,
  hrefWith,
  NextPageLink,
  one,
  PageHeader,
  Panel,
  PILL,
  TableFrame,
  TD,
  TH,
  type SearchParams,
} from "@/components/admin/admin-ui"
import { setUserMatureGrant } from "@/lib/admin/actions"
import { requireSupportPage } from "@/lib/admin/page-guard"
import { getAdminLedger, getAdminUser } from "@/lib/admin/reads"
import { BUCKET_LABELS } from "@/lib/billing/ledger-labels"
import { getMatureStatus, isMatureContentEnabled } from "@/lib/mature/status"

export const metadata: Metadata = { title: "Admin · User" }

const MATURE_VIA: Record<string, string> = {
  admin: "Admins can always use it",
  granted: "Granted by an admin",
  usage: "Meets the usage rule",
}

/** /admin/users/[id]: the account, its ledger (paginated), Adjust credits and mature content. */
export default async function AdminUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: SearchParams
}) {
  // Support reads the account and its ledger; changes are admin-only (decision 13.37).
  const staff = await requireSupportPage()
  const isAdmin = staff.role === "admin"
  const { id } = await params
  const user = await getAdminUser(id)
  if (!user) notFound()
  const query = await searchParams
  const cursor = one(query.before) ?? null
  const ledger = await getAdminLedger(user.id, cursor)
  // Hidden entirely while MATURE_CONTENT_ENABLED is off (decision 13.38).
  const mature = isMatureContentEnabled()
    ? await getMatureStatus(user.id)
    : null

  return (
    <>
      <PageHeader
        title={user.email}
        description={`Account ${user.id}`}
        action={
          <Link
            href={hrefWith("/admin/generations", { user: user.id })}
            className={PILL}
          >
            Generations ({formatNumber(user.generations)})
          </Link>
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Account">
          <dl className="grid grid-cols-2 gap-3 text-sm leading-5">
            <div>
              <dt className="text-[13px] text-muted-foreground">Role</dt>
              <dd>
                {user.role === "admin" ? "Admin" : "Member"}
                {user.adminSource ? ` (${user.adminSource})` : ""}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">Plan</dt>
              <dd className="capitalize">
                {user.plan}
                {user.subscription
                  ? ` · ${user.subscription.interval} · ${user.subscription.status}${user.subscription.cancelAtPeriodEnd ? " · ends at period end" : ""}`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">Created</dt>
              <dd>{formatDay(user.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">Renews</dt>
              <dd>{formatDay(user.planRenewsAt)}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">
                {BUCKET_LABELS.subscription}
              </dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatNumber(user.credits.subscription)}
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted-foreground">
                {BUCKET_LABELS.topup}
              </dt>
              <dd className="text-lg font-semibold tabular-nums">
                {formatNumber(user.credits.topup)}
              </dd>
            </div>
          </dl>
          {user.billingReview ? (
            <p className="rounded-xl border border-[#f5b94a]/40 bg-[#f5b94a]/10 px-3 py-2 text-sm leading-5">
              Flagged for billing review on{" "}
              {formatDay(user.billingReview.flaggedAt)}:{" "}
              {user.billingReview.reason}. Shortfall{" "}
              {formatNumber(user.billingReview.shortfall)} credits.
            </p>
          ) : null}
        </Panel>
        {isAdmin ? (
          <Panel title="Adjust credits">
            <AdjustCreditsForm
              userId={user.id}
              refId={randomUUID()}
              balances={user.credits}
            />
          </Panel>
        ) : null}
      </div>
      {mature && isAdmin ? (
        <Panel
          title="Mature content"
          action={
            <span className="flex flex-wrap items-center gap-1.5">
              <Badge tone={mature.eligible ? "good" : "neutral"}>
                {mature.eligible ? "Eligible" : "Not eligible"}
              </Badge>
              {mature.grant !== "auto" ? (
                <Badge tone={mature.grant === "blocked" ? "bad" : "info"}>
                  {mature.grant === "blocked" ? "Blocked" : "Granted"}
                </Badge>
              ) : null}
              <Badge tone={mature.enabled ? "warn" : "neutral"}>
                {mature.optIn ? "Switched on" : "Switched off"}
              </Badge>
            </span>
          }
        >
          <p className="text-sm leading-5 text-muted-foreground">
            Lets the user relax Marketing Studio Image’s moderation to the
            provider’s “low” level once they switch it on. The provider still
            blocks disallowed content, and those runs can’t be published.{" "}
            {mature.via
              ? `${MATURE_VIA[mature.via]}.`
              : mature.grant === "blocked"
                ? "Blocked by an admin."
                : "The usage rule is not met."}
          </p>
          <ul className="flex flex-col gap-1 text-sm leading-5">
            {mature.reasons.map((reason) => (
              <li key={reason.id} className="flex items-center gap-2">
                <Badge tone={reason.met ? "good" : "neutral"}>
                  {reason.met ? "Met" : "Not met"}
                </Badge>
                {reason.label}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {mature.grant !== "granted" ? (
              <ActionButton
                action={setUserMatureGrant.bind(null, {
                  userId: user.id,
                  grant: "granted",
                })}
                confirm="Let this user turn on mature content?"
              >
                Grant
              </ActionButton>
            ) : null}
            {mature.grant !== "blocked" ? (
              <ActionButton
                action={setUserMatureGrant.bind(null, {
                  userId: user.id,
                  grant: "blocked",
                })}
                confirm="Turn mature content off for this user?"
              >
                Block
              </ActionButton>
            ) : null}
            {mature.grant !== "auto" ? (
              <ActionButton
                action={setUserMatureGrant.bind(null, {
                  userId: user.id,
                  grant: "auto",
                })}
              >
                Reset to auto
              </ActionButton>
            ) : null}
          </div>
        </Panel>
      ) : null}
      <Panel title="Ledger" id="ledger">
        {ledger.rows.length === 0 ? (
          <EmptyState>No ledger entries.</EmptyState>
        ) : (
          <TableFrame>
            <thead>
              <tr>
                <th className={TH}>When</th>
                <th className={TH}>Entry</th>
                <th className={TH}>Bucket</th>
                <th className={`${TH} text-right`}>Change</th>
                <th className={`${TH} text-right`}>Balance</th>
                <th className={TH}>Reference</th>
              </tr>
            </thead>
            <tbody>
              {ledger.rows.map((row) => (
                <tr key={row.id}>
                  <td className={`${TD} whitespace-nowrap`}>
                    {formatDateTime(row.at)}
                  </td>
                  <td className={TD}>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {row.label}
                      {row.reason === "admin_adjust" ? (
                        <Badge tone="info">Admin</Badge>
                      ) : null}
                    </span>
                    {row.note ? (
                      <span className="block text-xs leading-4 text-muted-foreground">
                        {row.note}
                      </span>
                    ) : null}
                  </td>
                  <td className={TD}>{BUCKET_LABELS[row.bucket]}</td>
                  <td
                    className={`${TD} text-right font-semibold tabular-nums ${row.delta > 0 ? "text-[#5fd39a]" : ""}`}
                  >
                    {row.delta > 0 ? "+" : "−"}
                    {formatNumber(Math.abs(row.delta))}
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>
                    {formatNumber(row.balanceAfter)}
                  </td>
                  <td
                    className={`${TD} font-mono text-[11px] leading-4 break-all text-muted-foreground`}
                  >
                    {row.ref}
                    {row.adminId ? ` · by ${row.adminId}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
        <NextPageLink
          href={
            ledger.nextCursor
              ? `${hrefWith(`/admin/users/${user.id}`, { before: ledger.nextCursor })}#ledger`
              : null
          }
        />
      </Panel>
    </>
  )
}
