import type { Metadata } from "next"

import { AudioUnavailable } from "@/components/generator/audio-unavailable"
import { GeneratorPage } from "@/components/generator/generator-page"
import { modelsForSurface } from "@/generation/catalog"
import { visibleModels } from "@/lib/providers/config"
import type { SearchParams } from "@/lib/site/params"

export const metadata: Metadata = { title: "Audio" }
// A provider call runs after the response of the Generate action
// (decision 13.33); give it the route's full lifetime.
export const maxDuration = 300

/**
 * Audio (decisions 13.21, 13.33): the full generator as soon as the catalog
 * has a verified audio model whose provider is configured (ElevenLabs,
 * with ELEVENLABS_API_KEY); until then the honest state in the generator
 * layout, with no Generate button and no fake model.
 */
export default function AudioPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  if (!visibleModels(modelsForSurface("audio")).length)
    return <AudioUnavailable />
  return <GeneratorPage surface="audio" searchParams={searchParams} />
}
