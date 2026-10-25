import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ActionButton } from "@/components/admin/action-button"
import { PageHeader, Panel, PILL } from "@/components/admin/admin-ui"
import { PresetForm } from "@/components/admin/preset-form"
import { MODELS } from "@/generation/catalog"
import { deletePreset } from "@/lib/admin/actions"
import { requireAdminPage } from "@/lib/admin/page-guard"
import { getAdminPreset } from "@/lib/admin/reads"
import { presetHref } from "@/lib/presets/types"

export const metadata: Metadata = { title: "Admin · Preset" }

/** /admin/presets/[slug]: edit or delete one effect preset. */
export default async function AdminPresetPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  await requireAdminPage()
  const { slug } = await params
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) notFound()
  const preset = await getAdminPreset(slug)
  if (!preset) notFound()
  const { problem, ...values } = preset

  return (
    <>
      <PageHeader
        title={preset.title}
        description={preset.slug}
        action={
          <span className="flex flex-wrap items-center gap-2">
            {preset.active && !problem ? (
              <Link
                href={presetHref(preset.surface, preset.slug)}
                className={PILL}
              >
                Open in generator
              </Link>
            ) : null}
            <ActionButton
              action={deletePreset.bind(null, { slug: preset.slug })}
              confirm="Delete this preset for good?"
              pendingLabel="Deleting…"
              redirectTo="/admin/presets"
            >
              Delete
            </ActionButton>
          </span>
        }
      />
      {problem ? (
        <p
          role="status"
          className="rounded-xl border border-[#ff6b6b]/40 bg-[#ff6b6b]/10 px-3 py-2 text-sm leading-5"
        >
          Hidden from Effects: {problem}
        </p>
      ) : null}
      <Panel title="Preset">
        <PresetForm
          originalSlug={preset.slug}
          initial={values}
          models={MODELS.map((model) => ({
            id: model.id,
            label: model.label,
            surface: model.surface,
          }))}
        />
      </Panel>
    </>
  )
}
