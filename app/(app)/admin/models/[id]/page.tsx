import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { ActionButton } from "@/components/admin/action-button"
import {
  Badge,
  formatDateTime,
  PageHeader,
  Panel,
} from "@/components/admin/admin-ui"
import { ModelToggle } from "@/components/admin/model-toggle"
import { PriceRuleEditor } from "@/components/admin/price-rule-editor"
import { resetModelPrice } from "@/lib/admin/actions"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { getAdminModel } from "@/lib/admin/reads"

export const metadata: Metadata = { title: "Admin · Model pricing" }

function Price({ from }: { from: { credits: number; usd: number } | null }) {
  if (!from) return <>no price</>
  return (
    <>
      {from.credits} credits (${from.usd})
    </>
  )
}

/**
 * /admin/models/[id]: the model's rules per workflow, each editable
 * through the constrained rule form, plus "Reset to seed".
 */
export default async function AdminModelPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireAdminPage()
  const { id } = await params
  let modelId: string
  try {
    modelId = decodeURIComponent(id)
  } catch {
    notFound()
  }
  const model = await getAdminModel(modelId)
  if (!model) notFound()
  const shared = model.workflows.filter((workflow) => !workflow.own)

  return (
    <>
      <PageHeader
        title={model.label}
        description={`${model.id} · ${model.surface}`}
        action={
          <ModelToggle
            modelId={model.id}
            label={model.label}
            enabled={model.enabled}
          />
        }
      />
      <Panel
        title="Pricing state"
        action={
          <ActionButton
            action={resetModelPrice.bind(null, { modelId: model.id })}
            confirm="Replace every rule with the seed?"
            pendingLabel="Resetting…"
          >
            Reset to seed
          </ActionButton>
        }
      >
        <dl className="grid grid-cols-1 gap-3 text-sm leading-5 sm:grid-cols-3">
          <div>
            <dt className="text-[13px] text-muted-foreground">From</dt>
            <dd>
              <Price from={model.from} />
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Seed</dt>
            <dd>
              <Price from={model.seedFrom} />
              {model.seedEnabled ? "" : " · hidden by the seed"}
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">Source</dt>
            <dd className="flex flex-wrap items-center gap-1.5">
              {model.source ?? "Not seeded"}
              {model.overriddenAt ? (
                <Badge tone="info">
                  Override {formatDateTime(model.overriddenAt)}
                </Badge>
              ) : null}
            </dd>
          </div>
        </dl>
        {model.notes.length > 0 ? (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-5 text-muted-foreground">
            {model.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
      </Panel>
      {model.workflows.map((workflow) => (
        <Panel
          key={workflow.id}
          title={workflow.label}
          id={`workflow-${workflow.id}`}
        >
          <p className="text-sm leading-5">
            {workflow.summary}
            <span className="block font-mono text-[11px] leading-4 text-muted-foreground">
              {workflow.path}
              {workflow.own ? "" : " · uses the default rule"}
            </span>
          </p>
          <details className="rounded-xl bg-white/[0.03] px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold">
              Edit this workflow&apos;s rule
            </summary>
            <PriceRuleEditor
              modelId={model.id}
              workflowId={workflow.id}
              initialRule={workflow.rule}
              settingKeys={model.settingKeys}
              roles={model.roles}
            />
          </details>
        </Panel>
      ))}
      <Panel title="Default rule" id="workflow-default">
        <p className="text-sm leading-5">
          {model.defaultSummary}
          <span className="block text-[12px] leading-4 text-muted-foreground">
            {shared.length === 0
              ? "Every workflow has its own rule, so this one is not used."
              : `Used by ${shared.map((workflow) => workflow.label).join(", ")}.`}
          </span>
        </p>
        <details className="rounded-xl bg-white/[0.03] px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold">
            Edit the default rule
          </summary>
          <PriceRuleEditor
            modelId={model.id}
            workflowId={null}
            initialRule={model.defaultRule}
            settingKeys={model.settingKeys}
            roles={model.roles}
          />
        </details>
      </Panel>
    </>
  )
}
