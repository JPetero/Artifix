import type { Metadata } from "next"
import Link from "next/link"

import {
  Badge,
  FOCUS,
  formatDay,
  PageHeader,
  TableFrame,
  TD,
  TH,
} from "@/components/admin/admin-ui"
import { ModelToggle } from "@/components/admin/model-toggle"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { listAdminModels } from "@/lib/admin/reads"

export const metadata: Metadata = { title: "Admin · Models" }

/**
 * /admin/models: every catalog entry with its model_pricing state. The
 * switch shows or hides a model for new submits; "Price" opens the rule
 * editor. Read fresh from the database, not from the one-minute cache.
 */
export default async function AdminModelsPage() {
  await requireAdminPage()
  const models = await listAdminModels()
  const enabled = models.filter((model) => model.enabled).length
  return (
    <>
      <PageHeader
        title="Models"
        description={`${enabled} of ${models.length} catalog models are on sale. Changes apply to new submits right away.`}
      />
      <TableFrame>
        <thead>
          <tr>
            <th className={TH}>Model</th>
            <th className={TH}>Enabled</th>
            <th className={TH}>Price rule</th>
            <th className={`${TH} text-right`}>From</th>
            <th className={TH}>Source</th>
          </tr>
        </thead>
        <tbody>
          {models.map((model) => (
            <tr key={model.id}>
              <td className={TD}>
                <Link
                  href={`/admin/models/${encodeURIComponent(model.id)}`}
                  className={`font-medium hover:underline ${FOCUS}`}
                >
                  {model.label}
                </Link>
                <span className="block font-mono text-[11px] leading-4 text-muted-foreground">
                  {model.id} · {model.surface} · {model.workflows}{" "}
                  {model.workflows === 1 ? "workflow" : "workflows"}
                </span>
              </td>
              <td className={TD}>
                {model.priced ? (
                  <ModelToggle
                    modelId={model.id}
                    label={model.label}
                    enabled={model.enabled}
                  />
                ) : (
                  <Badge tone="warn">Not seeded</Badge>
                )}
              </td>
              <td className={`${TD} text-[13px]`}>
                {model.ruleSummary ?? "—"}
              </td>
              <td className={`${TD} text-right whitespace-nowrap tabular-nums`}>
                {model.from ? (
                  <>
                    {model.from.credits} cr
                    <span className="block text-[11px] leading-4 text-muted-foreground">
                      ${model.from.usd}
                    </span>
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td className={`${TD} text-[13px]`}>
                <span className="flex flex-col items-start gap-1">
                  <span className="text-muted-foreground">
                    {model.source ?? "—"}
                  </span>
                  {model.overriddenAt ? (
                    <Badge tone="info">
                      Override {formatDay(model.overriddenAt)}
                    </Badge>
                  ) : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </TableFrame>
    </>
  )
}
