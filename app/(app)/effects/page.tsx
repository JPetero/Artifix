import type { Metadata } from "next"

import { EffectsGallery } from "@/components/effects/effects-gallery"
import { listActivePresets, listPresetCategories } from "@/lib/presets/read"
import { firstParam, type SearchParams } from "@/lib/site/params"
import { settleWithin } from "@/lib/site/server"

export const metadata: Metadata = {
  title: "Effects",
  description:
    "One-click presets for camera moves, cinematic looks, product shots, portraits and styles.",
}

const READ_TIMEOUT_MS = 4_000

/**
 * Effects gallery (brief §9, ui-inventory §4.5.1). Public: signed-out
 * visitors browse it too. `?category=<key>` filters; an unknown key shows
 * everything. The presets read degrades to the empty state.
 */
export default async function EffectsPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const requested = firstParam((await searchParams).category)
  const [presets, categories] = await Promise.all([
    settleWithin(listActivePresets(), READ_TIMEOUT_MS, [], "effects read"),
    settleWithin(
      listPresetCategories(),
      READ_TIMEOUT_MS,
      [],
      "effect categories read"
    ),
  ])
  const active = categories.find((category) => category.key === requested)
  return (
    <EffectsGallery
      presets={
        active
          ? presets.filter((preset) => preset.categoryKey === active.key)
          : presets
      }
      categories={categories}
      activeCategory={active?.key}
      total={presets.length}
    />
  )
}
