import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { SiteMediaFill } from "@/components/site/site-media"
import { getModel } from "@/generation/catalog"
import { siteMediaKey } from "@/lib/site/media-keys"
import { studioHref, type StudioMeta } from "@/lib/studios/registry"

import { StudioArt } from "./studio-art"
import { StudioPriceFrom } from "./studio-price-from"

/** One card of the /studios index: art, name, pitch, models and price. */
export function StudioCard({ studio }: { studio: StudioMeta }) {
  return (
    <Link
      href={studioHref(studio.slug)}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-white/8 bg-(--panel-bg) transition-colors hover:border-white/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <div className="relative [aspect-ratio:16/10]">
        <SiteMediaFill
          mediaKey={siteMediaKey.studio(studio.slug)}
          className="transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        >
          <StudioArt
            variant={studio.art}
            uid={`card-${studio.slug}`}
            className="transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        </SiteMediaFill>
        {studio.badge ? (
          <span className="absolute top-3 left-3 -skew-x-12 rounded-md bg-white px-2 py-0.5 text-[11px] leading-4 font-bold text-[rgb(11,11,11)]">
            {studio.badge}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-heading text-xl leading-7 font-bold tracking-[-0.02em] uppercase">
            {studio.name}
          </h2>
          <ArrowRight
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          />
        </div>
        <p className="text-sm leading-5 text-muted-foreground">
          {studio.tagline}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2 text-xs text-muted-foreground">
          <span className="rounded-md bg-white/5 px-1.5 py-0.5">
            {studio.output}
          </span>
          {studio.models.map((id) => (
            <span key={id} className="rounded-md bg-white/5 px-1.5 py-0.5">
              {getModel(id).label}
            </span>
          ))}
          <StudioPriceFrom
            models={studio.models}
            className="ml-auto font-medium text-foreground tabular-nums"
          />
        </div>
      </div>
    </Link>
  )
}
