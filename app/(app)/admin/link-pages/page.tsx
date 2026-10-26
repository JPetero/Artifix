import type { Metadata } from "next"
import Link from "next/link"

import { ActionButton } from "@/components/admin/action-button"
import {
  Badge,
  EmptyState,
  FIELD,
  FOCUS,
  formatDay,
  one,
  PageHeader,
  PILL,
  TableFrame,
  TD,
  TH,
  type SearchParams,
} from "@/components/admin/admin-ui"
import { setLinkPageDisabled } from "@/lib/admin/actions"
import { requireSupportPage } from "@/lib/admin/page-guard"
import { listAdminLinkPages } from "@/lib/admin/reads"
import { linkPagePath, normalizeSlug } from "@/lib/link-pages/validate"

export const metadata: Metadata = { title: "Admin · Link pages" }

/**
 * /admin/link-pages (decision 13.64): every link-in-bio page newest first,
 * with the domains its buttons lead to. Disable takes a page off /l/[slug]
 * (it answers 404); Enable puts it back. Admins and support.
 */
export default async function AdminLinkPagesPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  await requireSupportPage()
  const params = await searchParams
  const slug = normalizeSlug(one(params.slug) ?? "").slice(0, 40)
  const disabledOnly = one(params.disabled) === "1"
  const pages = await listAdminLinkPages({
    disabledOnly,
    ...(slug ? { slug } : {}),
  })
  return (
    <>
      <PageHeader
        title="Link pages"
        description="Public link-in-bio pages. A disabled page answers 404."
      />
      <form
        role="search"
        action="/admin/link-pages"
        className="flex flex-wrap items-center gap-2"
      >
        <input
          name="slug"
          type="search"
          defaultValue={slug}
          placeholder="Exact address, e.g. maya"
          aria-label="Address"
          className={`${FIELD} w-full max-w-xs`}
        />
        <label className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            name="disabled"
            value="1"
            defaultChecked={disabledOnly}
            className="size-4 accent-(--primary)"
          />
          Disabled only
        </label>
        <button type="submit" className={PILL}>
          Filter
        </button>
      </form>
      {pages.length === 0 ? (
        <EmptyState>No link page matches.</EmptyState>
      ) : (
        <TableFrame>
          <thead>
            <tr>
              <th className={TH}>Page</th>
              <th className={TH}>Links to</th>
              <th className={TH}>Flags</th>
              <th className={TH}>Owner</th>
              <th className={TH}>Created</th>
              <th className={TH}>Action</th>
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => (
              <tr key={page.id}>
                <td className={TD}>
                  <div className="flex flex-col">
                    <span className="font-semibold">{page.displayName}</span>
                    {page.disabled ? (
                      <span className="text-xs text-muted-foreground">
                        {linkPagePath(page.slug)}
                      </span>
                    ) : (
                      <a
                        href={linkPagePath(page.slug)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`text-xs text-muted-foreground hover:underline ${FOCUS}`}
                      >
                        {linkPagePath(page.slug)}
                      </a>
                    )}
                  </div>
                </td>
                <td className={TD}>
                  {page.domains.length > 0 ? page.domains.join(", ") : "—"}
                  <span className="block text-xs text-muted-foreground">
                    {page.buttonCount}{" "}
                    {page.buttonCount === 1 ? "button" : "buttons"}
                  </span>
                </td>
                <td className={TD}>
                  <span className="flex flex-wrap gap-1">
                    {page.disabled ? <Badge tone="bad">Disabled</Badge> : null}
                    {page.adult ? <Badge tone="warn">18+</Badge> : null}
                    {page.aiCharacter ? <Badge tone="info">AI</Badge> : null}
                  </span>
                </td>
                <td className={TD}>
                  <Link
                    href={`/admin/users/${page.ownerId}`}
                    className={`hover:underline ${FOCUS}`}
                  >
                    {page.ownerEmail ?? page.ownerId}
                  </Link>
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  {formatDay(page.createdAt)}
                </td>
                <td className={TD}>
                  {page.disabled ? (
                    <ActionButton
                      action={setLinkPageDisabled.bind(null, {
                        id: page.id,
                        disabled: false,
                      })}
                      pendingLabel="Enabling…"
                    >
                      Enable
                    </ActionButton>
                  ) : (
                    <ActionButton
                      primary
                      action={setLinkPageDisabled.bind(null, {
                        id: page.id,
                        disabled: true,
                      })}
                      confirm="Take this page down?"
                      pendingLabel="Disabling…"
                    >
                      Disable
                    </ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </>
  )
}
