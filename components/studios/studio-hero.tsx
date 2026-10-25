import Link from "next/link"
import { ChevronLeft } from "lucide-react"

import { getModel } from "@/generation/catalog"
import { SiteMediaFill } from "@/components/site/site-media"
import { siteMediaKey } from "@/lib/site/media-keys"
import { generatorHref } from "@/lib/site/nav-menus"
import type { StudioMeta } from "@/lib/studios/registry"
import { STUDIOS_HREF } from "@/lib/studios/registry"

import { StudioArt } from "./studio-art"
import { StudioPriceFrom } from "./studio-price-from"

/**
 * A studio's hero (decision 13.32): name, one-line pitch, what it does, the
 * catalog models that power it (each opens in its generator), and the three
 * steps. The art is the studio's showcase media, else our SVG art
 * (decision 13.34).
 */
export function StudioHero({ studio }: { studio: StudioMeta }) {
  return (
    <header className="flex flex-col gap-6">
      <Link
        href={STUDIOS_HREF}
        className="inline-flex h-8 w-fit items-center gap-1 rounded-lg bg-white/5 pr-3 pl-2 text-sm font-medium transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ChevronLeft aria-hidden className="size-4" />
        All studios
      </Link>
      <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-10">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <span className="rounded-full bg-white/5 px-2.5 py-1">Studio</span>
            <span className="rounded-full bg-white/5 px-2.5 py-1">
              {studio.output}
            </span>
            <StudioPriceFrom
              models={studio.models}
              className="rounded-full bg-white/5 px-2.5 py-1 tabular-nums"
            />
          </div>
          <h1 className="font-heading text-[32px] leading-9 font-bold tracking-[-0.04em] uppercase md:text-[56px] md:leading-[60px]">
            {studio.name}
          </h1>
          <p className="text-base font-medium md:text-lg">{studio.tagline}</p>
          <p className="max-w-[640px] text-sm leading-6 text-muted-foreground md:text-base">
            {studio.explainer}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Powered by</span>
            {studio.models.map((id) => {
              const model = getModel(id)
              return (
                <Link
                  key={id}
                  href={generatorHref(model.surface, model.id)}
                  className="rounded-md border border-white/10 px-2 py-0.5 text-xs font-medium transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {model.label}
                </Link>
              )
            })}
          </div>
        </div>
        <div className="relative [aspect-ratio:16/10] overflow-hidden rounded-2xl border border-white/8">
          <SiteMediaFill mediaKey={siteMediaKey.studio(studio.slug)} eager>
            <StudioArt variant={studio.art} uid="hero" />
          </SiteMediaFill>
        </div>
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {studio.steps.map((step, index) => (
          <li
            key={step.title}
            className="flex gap-3 rounded-xl border border-white/8 bg-white/[0.03] p-3"
          >
            <span className="font-heading text-2xl leading-none font-bold text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold">{step.title}</span>
              <span className="text-xs leading-4 text-muted-foreground">
                {step.body}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </header>
  )
}
