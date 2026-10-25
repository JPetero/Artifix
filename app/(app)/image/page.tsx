import type { Metadata } from "next"

import { GeneratorPage } from "@/components/generator/generator-page"
import type { SearchParams } from "@/lib/site/params"

export const metadata: Metadata = {
  title: "Image",
  description:
    "Create and edit images from a prompt or your own references, with a choice of image models in one place.",
}
// Direct-provider image calls run after the Generate action's response
// (decision 13.33) and can take two minutes: the route's full lifetime.
export const maxDuration = 300

/**
 * Image generator (brief §9, decision 13.7): the left control panel with
 * Create / Edit and the image history. `?model=`, `?tab=` and `?preset=`
 * select the model, tab and effect.
 */
export default function ImagePage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  return <GeneratorPage surface="image" searchParams={searchParams} />
}
