import type { Metadata } from "next"
import Link from "next/link"

import {
  Badge,
  EmptyState,
  FOCUS,
  PageHeader,
  PRIMARY,
  TableFrame,
  TD,
  TH,
} from "@/components/admin/admin-ui"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { listAdminPresets } from "@/lib/admin/reads"

export const metadata: Metadata = { title: "Admin · Presets" }

/**
 * /admin/presets: every effect preset in gallery order, with the reason
 * when one fails validation (Effects then hides it).
 */
export default async function AdminPresetsPage() {
  await requireAdminPage()
  const presets = await listAdminPresets()
  return (
    <>
      <PageHeader
        title="Presets"
        description="Effects in gallery order. Only active presets that pass validation are listed on Effects."
        action={
          <Link href="/admin/presets/new" className={PRIMARY}>
            New preset
          </Link>
        }
      />
      {presets.length === 0 ? (
        <EmptyState>
          No presets yet. Seed them with pnpm db:seed:presets or create one.
        </EmptyState>
      ) : (
        <TableFrame>
          <thead>
            <tr>
              <th className={TH}>Preset</th>
              <th className={TH}>Category</th>
              <th className={TH}>Model</th>
              <th className={`${TH} text-right`}>Order</th>
              <th className={TH}>State</th>
            </tr>
          </thead>
          <tbody>
            {presets.map((preset) => (
              <tr key={preset.slug}>
                <td className={TD}>
                  <Link
                    href={`/admin/presets/${preset.slug}`}
                    className={`font-medium hover:underline ${FOCUS}`}
                  >
                    {preset.title}
                  </Link>
                  <span className="block font-mono text-[11px] leading-4 text-muted-foreground">
                    {preset.slug}
                  </span>
                </td>
                <td className={TD}>{preset.category}</td>
                <td className={TD}>
                  {preset.modelLabel}
                  <span className="block text-[11px] leading-4 text-muted-foreground">
                    {preset.surface}
                  </span>
                </td>
                <td className={`${TD} text-right tabular-nums`}>
                  {preset.order}
                </td>
                <td className={`${TD} max-w-80`}>
                  <span className="flex flex-wrap gap-1">
                    {preset.active ? (
                      <Badge tone="good">Active</Badge>
                    ) : (
                      <Badge>Inactive</Badge>
                    )}
                    {preset.problem ? <Badge tone="bad">Invalid</Badge> : null}
                  </span>
                  {preset.problem ? (
                    <span className="mt-1 block text-[12px] leading-4 text-[#ff8a8a]">
                      {preset.problem}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </>
  )
}
