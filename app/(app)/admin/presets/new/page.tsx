import type { Metadata } from "next"

import { PageHeader, Panel } from "@/components/admin/admin-ui"
import { EMPTY_PRESET, PresetForm } from "@/components/admin/preset-form"
import { MODELS } from "@/generation/catalog"
import { requireAdminPage } from "@/lib/admin/page-guard"

export const metadata: Metadata = { title: "Admin · New preset" }

/** /admin/presets/new: a new effect, validated against the catalog on save. */
export default async function AdminNewPresetPage() {
  await requireAdminPage()
  return (
    <>
      <PageHeader
        title="New preset"
        description="Starts inactive; turn it on once it looks right."
      />
      <Panel title="Preset">
        <PresetForm
          originalSlug={null}
          initial={EMPTY_PRESET}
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
