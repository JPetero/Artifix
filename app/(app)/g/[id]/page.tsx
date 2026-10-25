import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"

import { PublicationView } from "@/components/community/publication-view"
import { settingRows } from "@/lib/community/details"
import { getPublicGeneration } from "@/lib/community/read"
import { getViewer, settleWithin } from "@/lib/site/server"

type Params = Promise<{ id: string }>

/** One read per request, shared by the metadata and the page. */
const readGeneration = cache(async (id: string) => {
  const viewer = await getViewer()
  return settleWithin(
    getPublicGeneration(id, viewer?.id),
    5_000,
    null,
    "public generation read"
  )
})

function caption(prompt: string, model: string): string {
  const text = prompt.replace(/\s+/g, " ").trim()
  if (!text) return `Made with ${model}`
  return text.length > 140 ? `${text.slice(0, 139).trimEnd()}…` : text
}

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const generation = await readGeneration((await params).id)
  if (!generation) return { title: "Not found" }
  const description = caption(generation.prompt, generation.modelLabel)
  const image = generation.outputs.find((output) => output.kind === "image")
  return {
    title: `${generation.surface === "video" ? "Video" : "Image"} by ${generation.author.handle}`,
    description,
    openGraph: {
      description,
      ...(image ? { images: [{ url: image.url }] } : {}),
    },
  }
}

/**
 * A published generation (brief §9 /g/[id], §10): media, prompt, model,
 * settings, anonymized author, Recreate, Report and the owner's Unpublish.
 * Anything not published (private, deleted, unknown) is a 404, so a
 * private prompt is never shown. Signed-out visitors can open it.
 */
export default async function PublicGenerationPage({
  params,
}: {
  params: Params
}) {
  const generation = await readGeneration((await params).id)
  if (!generation) notFound()
  return (
    <PublicationView
      generation={generation}
      rows={settingRows(generation.modelId, generation.settings)}
    />
  )
}
