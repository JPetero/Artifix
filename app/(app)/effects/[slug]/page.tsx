import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { EffectDetail } from "@/components/effects/effect-detail"
import { settingRows } from "@/lib/community/details"
import { listCommunityFeed } from "@/lib/community/read"
import { getActivePreset, listRelatedPresets } from "@/lib/presets/read"
import { settleWithin } from "@/lib/site/server"

type Params = Promise<{ slug: string }>

const READ_TIMEOUT_MS = 4_000

const readPreset = cache((slug: string) =>
  settleWithin(getActivePreset(slug), READ_TIMEOUT_MS, null, "effect read")
)

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const preset = await readPreset((await params).slug)
  if (!preset) return { title: "Not found" }
  return {
    title: `${preset.title} effect`,
    description: preset.description || `${preset.title}: a one-click preset.`,
  }
}

/**
 * One effect (brief §9, ui-inventory §4.5.2, decision 6.14). Unknown and
 * inactive slugs (and presets whose model left the catalog) are a 404.
 * Examples are published generations made with this effect.
 */
export default async function EffectPage({ params }: { params: Params }) {
  const preset = await readPreset((await params).slug)
  if (!preset) notFound()
  const [examples, related] = await Promise.all([
    settleWithin(
      listCommunityFeed({ presetId: preset.slug, limit: 10 }).then(
        (page) => page.items
      ),
      READ_TIMEOUT_MS,
      [],
      "effect examples read"
    ),
    settleWithin(
      listRelatedPresets(preset, 6),
      READ_TIMEOUT_MS,
      [],
      "related effects read"
    ),
  ])
  return (
    <EffectDetail
      preset={preset}
      settings={settingRows(preset.modelId, preset.settings)}
      examples={examples}
      related={related}
    />
  )
}
