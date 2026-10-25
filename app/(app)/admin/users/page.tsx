import type { Metadata } from "next"
import Link from "next/link"

import {
  Badge,
  EmptyState,
  FIELD,
  FOCUS,
  formatDay,
  formatNumber,
  one,
  PageHeader,
  PILL,
  TableFrame,
  TD,
  TH,
  type SearchParams,
} from "@/components/admin/admin-ui"
import { requireSupportPage } from "@/lib/admin/page-guard"
import { searchUsers } from "@/lib/admin/reads"
import { BUCKET_LABELS } from "@/lib/billing/ledger-labels"

export const metadata: Metadata = { title: "Admin · Users" }

/** /admin/users: search by email prefix or id; newest accounts when empty. */
export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  await requireSupportPage()
  const params = await searchParams
  const q = (one(params.q) ?? "").slice(0, 320)
  const flagged = one(params.flagged) === "1"
  const users = await searchUsers({ q, flagged, limit: 50 })
  return (
    <>
      <PageHeader
        title="Users"
        description="Search by email (prefix, any case) or account id."
      />
      <form
        role="search"
        action="/admin/users"
        className="flex flex-wrap items-center gap-2"
      >
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="name@example.com or 24-character id"
          aria-label="Email or id"
          className={`${FIELD} w-full max-w-md`}
        />
        <label className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            name="flagged"
            value="1"
            defaultChecked={flagged}
            className="size-4 accent-(--primary)"
          />
          Flagged for billing review
        </label>
        <button type="submit" className={PILL}>
          Search
        </button>
      </form>
      {users.length === 0 ? (
        <EmptyState>No account matches.</EmptyState>
      ) : (
        <TableFrame>
          <thead>
            <tr>
              <th className={TH}>Email</th>
              <th className={TH}>Role</th>
              <th className={TH}>Plan</th>
              <th className={`${TH} text-right`}>
                {BUCKET_LABELS.subscription}
              </th>
              <th className={`${TH} text-right`}>{BUCKET_LABELS.topup}</th>
              <th className={TH}>Created</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td className={TD}>
                  <Link
                    href={`/admin/users/${user.id}`}
                    className={`font-medium hover:underline ${FOCUS}`}
                  >
                    {user.email}
                  </Link>
                  <span className="block font-mono text-[11px] leading-4 text-muted-foreground">
                    {user.id}
                  </span>
                </td>
                <td className={TD}>
                  <span className="flex flex-wrap gap-1">
                    {user.role === "admin" ? (
                      <Badge tone="info">Admin</Badge>
                    ) : (
                      <Badge>Member</Badge>
                    )}
                    {user.flagged ? <Badge tone="warn">Review</Badge> : null}
                  </span>
                </td>
                <td className={`${TD} capitalize`}>{user.plan}</td>
                <td className={`${TD} text-right tabular-nums`}>
                  {formatNumber(user.credits.subscription)}
                </td>
                <td className={`${TD} text-right tabular-nums`}>
                  {formatNumber(user.credits.topup)}
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {formatDay(user.createdAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </>
  )
}
