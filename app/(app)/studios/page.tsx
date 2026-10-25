import type { Metadata } from "next"
import { LayoutGrid } from "lucide-react"

import { StudioCard } from "@/components/studios/studio-card"
import { STUDIOS } from "@/lib/studios/registry"

export const metadata: Metadata = {
  title: "Studios",
  description:
    "Guided workflows for cinematic shots, ad creative, virtual characters, photo sets and video remakes.",
}

/**
 * The studios index (decision 13.32): one card per studio. Public; the
 * studios themselves ask for sign-in only to upload or generate.
 */
export default function StudiosPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-8 px-4 pt-6 pb-12 md:px-8 md:pt-12">
      <header className="flex flex-col items-start gap-3 md:items-center md:text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs leading-4 font-semibold tracking-wide text-muted-foreground uppercase">
          <LayoutGrid aria-hidden className="size-3.5" />
          {STUDIOS.length} studios
        </span>
        <h1 className="font-heading text-[32px] leading-9 font-bold tracking-[-0.04em] uppercase md:text-[72px] md:leading-[76px]">
          Studios
        </h1>
        <p className="max-w-[600px] text-sm leading-5 text-muted-foreground md:text-base md:leading-6">
          Purpose-built workflows on top of our models: answer a few guided
          steps and get finished shots, ads, characters, photo sets and remakes,
          saved to your library.
        </p>
      </header>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {STUDIOS.map((studio) => (
          <li key={studio.slug}>
            <StudioCard studio={studio} />
          </li>
        ))}
      </ul>
    </div>
  )
}
