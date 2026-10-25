import { redirect } from "next/navigation"

import { MODELS, entryTabs, resolveModelId } from "@/generation/catalog"
import type { Surface } from "@/generation/catalog"
import { GeneratorLayout } from "@/layouts/generator"
import { getCurrentUserId } from "@/lib/auth/current-user"
import { getRecreateSource, type RecreateSource } from "@/lib/community/read"
import { getActivePreset } from "@/lib/presets/read"
import type { PresetView } from "@/lib/presets/types"
import { isModelHidden } from "@/lib/providers/config"
import type { SearchParams } from "@/lib/site/params"

import {
  generatorUrl,
  parseGeneratorParams,
  type PresetSeed,
  type RecreateSeed,
} from "./logic"

/** The fields of an effect the generator needs (nothing else reaches the browser). */
function toPresetSeed(view: PresetView): PresetSeed {
  return {
    slug: view.slug,
    title: view.title,
    surface: view.surface,
    modelId: view.modelId,
    tab: view.tab,
    ...(view.inputMode ? { inputMode: view.inputMode } : {}),
    promptTemplate: view.promptTemplate,
    ...(view.subjectHint ? { subjectHint: view.subjectHint } : {}),
    settings: view.settings,
    inputs: view.inputs.map((input) => ({
      role: input.role,
      kind: input.kind,
      label: input.label,
      required: input.required,
      ...(input.hint ? { hint: input.hint } : {}),
    })),
  }
}

function toRecreateSeed(source: RecreateSource): RecreateSeed {
  return {
    generationId: source.generationId,
    surface: source.surface,
    modelId: source.modelId,
    settings: source.settings,
    prompt: source.prompt,
    ...(source.presetId ? { presetId: source.presetId } : {}),
    ...(source.inputMode ? { inputMode: source.inputMode } : {}),
    // Inputs only come back for the viewer's own generation (decision 8.3).
    media: source.media.map((item) => ({
      role: item.role,
      kind: item.kind,
      url: item.url,
    })),
  }
}

/**
 * A generator page (`/image`, `/video`, `/audio` with a model): reads
 * `?model=`, `?tab=`, `?preset=`, `?recreate=` and `?animate=` on the
 * server, fetches the effect or the generation to recreate, and renders the
 * generator layout. A `?model=` of another surface goes to that page.
 */
export async function GeneratorPage({
  surface,
  searchParams,
}: {
  surface: Surface
  searchParams: SearchParams
}) {
  const parsed = parseGeneratorParams(await searchParams)
  // A model whose direct provider has no API key is hidden (decision
  // 13.33): its link opens the page on its default model instead.
  const linked = parsed.model
    ? MODELS.find((model) => model.id === resolveModelId(parsed.model!)?.model)
    : undefined
  const params =
    linked && isModelHidden(linked) ? { ...parsed, model: undefined } : parsed
  if (params.model && !params.recreate) {
    const id = resolveModelId(params.model)?.model
    const entry = MODELS.find((model) => model.id === id)
    if (entry && entry.surface !== surface)
      redirect(
        generatorUrl(
          entry.surface,
          entry.id,
          params.tab && entryTabs(entry).includes(params.tab)
            ? params.tab
            : entryTabs(entry)[0]!
        )
      )
  }
  const [view, source] = await Promise.all([
    params.preset ? getActivePreset(params.preset) : null,
    params.recreate
      ? getCurrentUserId().then((viewerId) =>
          getRecreateSource(params.recreate!, viewerId)
        )
      : null,
  ])
  return (
    <GeneratorLayout
      surface={surface}
      initialModel={params.model}
      initialTab={params.tab}
      presetSlug={params.preset}
      preset={view ? toPresetSeed(view) : null}
      {...(params.recreate
        ? { recreate: source ? toRecreateSeed(source) : null }
        : {})}
      animate={params.animate}
    />
  )
}
