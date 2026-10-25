import type { Metadata } from "next"
import Link from "next/link"

import {
  Badge,
  EmptyState,
  FIELD,
  FOCUS,
  formatDateTime,
  formatNumber,
  hrefWith,
  NextPageLink,
  one,
  PageHeader,
  PILL,
  statusTone,
  TableFrame,
  TD,
  TH,
  type SearchParams,
} from "@/components/admin/admin-ui"
import { MODELS } from "@/generation/catalog"
import { formatDuration } from "@/lib/admin/format"
import { generationFilterInput } from "@/lib/admin/inputs"
import { requireSupportPage } from "@/lib/admin/page-guard"
import { listAdminGenerations } from "@/lib/admin/reads"
import { GENERATION_STATUSES } from "@/lib/db/schemas"

export const metadata: Metadata = { title: "Admin · Generations" }

/**
 * /admin/generations: every user's runs, newest first, filtered by status,
 * model and user. Prompts show as a short preview only (moderation needs
 * a hint, not the text).
 */
export default async function AdminGenerationsPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  await requireSupportPage()
  const params = await searchParams
  const filter = generationFilterInput.parse({
    status: one(params.status) || undefined,
    model: one(params.model) || undefined,
    user: one(params.user) || undefined,
    cursor: one(params.before) || undefined,
  })
  const page = await listAdminGenerations(filter)
  const keep = {
    status: filter.status,
    model: filter.model,
    user: filter.user,
  }

  return (
    <>
      <PageHeader
        title="Generations"
        description="All runs, newest first. Times are from submit."
      />
      <form
        action="/admin/generations"
        className="flex flex-wrap items-center gap-2"
      >
        <select
          name="status"
          defaultValue={filter.status ?? ""}
          aria-label="Status"
          className={FIELD}
        >
          <option value="">Any status</option>
          {GENERATION_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        <select
          name="model"
          defaultValue={filter.model ?? ""}
          aria-label="Model"
          className={`${FIELD} max-w-64`}
        >
          <option value="">Any model</option>
          {MODELS.map((model) => (
            <option key={model.id} value={model.id}>
              {model.label} ({model.surface})
            </option>
          ))}
        </select>
        <input
          name="user"
          type="search"
          defaultValue={filter.user ?? ""}
          placeholder="User email or id"
          aria-label="User email or id"
          className={`${FIELD} w-64`}
        />
        <button type="submit" className={PILL}>
          Filter
        </button>
        {filter.status || filter.model || filter.user ? (
          <Link href="/admin/generations" className={PILL}>
            Clear
          </Link>
        ) : null}
      </form>
      {page.unknownUser ? (
        <EmptyState>No account has that email or id.</EmptyState>
      ) : page.rows.length === 0 ? (
        <EmptyState>No generations match.</EmptyState>
      ) : (
        <TableFrame>
          <thead>
            <tr>
              <th className={TH}>Submitted</th>
              <th className={TH}>User</th>
              <th className={TH}>Model</th>
              <th className={TH}>Status</th>
              <th className={`${TH} text-right`}>Credits</th>
              <th className={TH}>Timing</th>
              <th className={TH}>Prompt · error</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <tr key={row.id}>
                <td className={`${TD} whitespace-nowrap`}>
                  {formatDateTime(row.createdAt)}
                  <span className="block font-mono text-[11px] leading-4 text-muted-foreground">
                    {row.id.slice(0, 8)}
                  </span>
                </td>
                <td className={`${TD} max-w-48`}>
                  <Link
                    href={`/admin/users/${row.userId}`}
                    className={`block truncate hover:underline ${FOCUS}`}
                  >
                    {row.userEmail ?? row.userId}
                  </Link>
                </td>
                <td className={TD}>
                  {row.modelLabel}
                  <span className="block text-[11px] leading-4 text-muted-foreground">
                    {row.surface}
                  </span>
                </td>
                <td className={TD}>
                  <span className="flex flex-wrap gap-1">
                    <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                    {row.isPublic ? <Badge tone="info">Public</Badge> : null}
                    {row.deleted ? <Badge>Deleted</Badge> : null}
                  </span>
                </td>
                <td
                  className={`${TD} text-right whitespace-nowrap tabular-nums`}
                >
                  {row.waived ? (
                    <span className="inline-flex flex-col items-end">
                      <span>
                        {row.listCost === null
                          ? "—"
                          : formatNumber(row.listCost)}{" "}
                        list
                      </span>
                      <Badge tone="warn">Waived</Badge>
                    </span>
                  ) : (
                    formatNumber(row.cost)
                  )}
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {row.runMs === null ? "—" : formatDuration(row.runMs)}
                  {row.platformMs !== null ? (
                    <span className="block text-[11px] leading-4 text-muted-foreground">
                      platform {formatDuration(row.platformMs)}
                    </span>
                  ) : null}
                </td>
                <td className={`${TD} max-w-80`}>
                  <span className="line-clamp-2 text-[13px] leading-5 text-muted-foreground">
                    {row.promptPreview || "No prompt"}
                  </span>
                  {row.error ? (
                    <span className="mt-0.5 block text-[12px] leading-4 text-[#ff8a8a]">
                      {row.error}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
      <NextPageLink
        href={
          page.nextCursor
            ? hrefWith("/admin/generations", {
                ...keep,
                before: page.nextCursor,
              })
            : null
        }
      />
    </>
  )
}
