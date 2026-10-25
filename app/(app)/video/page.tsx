import type { Metadata } from "next"

import { GeneratorPage } from "@/components/generator/generator-page"
import type { SearchParams } from "@/lib/site/params"

export const metadata: Metadata = {
  title: "Video",
  description:
    "Turn a prompt or a still into video, edit clips and transfer motion, with the leading video models in one place.",
}

/**
 * Video generator (brief §9, decision 13.7): the left control panel with
 * Create Video / Edit Video / Motion Control and the video history.
 * `?model=`, `?tab=` and `?preset=` select the model, tab and effect;
 * `?animate=1` takes the image Animate handed over as the start frame.
 */
export default function VideoPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  return <GeneratorPage surface="video" searchParams={searchParams} />
}
