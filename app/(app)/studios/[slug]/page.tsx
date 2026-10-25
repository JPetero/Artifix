import type { ComponentType } from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { AdLabStudio } from "@/components/studios/ad-lab-studio"
import { PersonaStudio } from "@/components/studios/persona-studio"
import { PhotoRollStudio } from "@/components/studios/photo-roll-studio"
import { RecastStudio } from "@/components/studios/recast-studio"
import { ShotDirectorStudio } from "@/components/studios/shot-director-studio"
import { StudioHero } from "@/components/studios/studio-hero"
import { getStudio, STUDIOS, type StudioSlug } from "@/lib/studios/registry"

type Params = Promise<{ slug: string }>

const VIEWS: Record<StudioSlug, ComponentType> = {
  "shot-director": ShotDirectorStudio,
  "ad-lab": AdLabStudio,
  "persona-builder": PersonaStudio,
  "photo-roll": PhotoRollStudio,
  recast: RecastStudio,
}

export function generateStaticParams(): { slug: string }[] {
  return STUDIOS.map((studio) => ({ slug: studio.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const studio = getStudio((await params).slug)
  if (!studio) return { title: "Not found" }
  return { title: studio.name, description: studio.tagline }
}

/**
 * One studio (decision 13.32): its hero, then its guided form, which submits
 * ordinary generations over catalog models (they land in the library).
 * Unknown slugs are a 404.
 */
export default async function StudioPage({ params }: { params: Params }) {
  const studio = getStudio((await params).slug)
  if (!studio) notFound()
  const View = VIEWS[studio.slug]
  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-8 px-4 pt-4 pb-12 md:px-8 md:pt-6">
      <StudioHero studio={studio} />
      <View />
    </div>
  )
}
