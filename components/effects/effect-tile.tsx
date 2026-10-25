import Link from "next/link"
import { Image as ImageIcon, Sparkles, Video } from "lucide-react"

import type { PresetView } from "@/lib/presets/types"
import { cn } from "@/lib/utils"

import { EffectCover } from "./effect-cover"

/** Display aspect: tall and wide effects are clamped so no tile is a sliver. */
export function tileAspect(aspect: number): number {
  return Math.min(1.9, Math.max(0.56, aspect || 1))
}

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"

/**
 * One effect in the gallery (ui-inventory §4.5.1): the looping cover at the
 * effect's aspect; the title is always shown on touch screens, while on
 * desktop a hover or keyboard focus brings a scrim with the title and the
 * "Use effect" CTA. The tile itself opens the effect's page.
 */
export function EffectTile({
  preset,
  eager = false,
  compact = false,
}: {
  preset: PresetView
  eager?: boolean
  /** Smaller title, no hover CTA (related rails). */
  compact?: boolean
}) {
  const KindIcon = preset.surface === "video" ? Video : ImageIcon
  return (
    <article
      className="group relative overflow-hidden rounded-lg bg-(--surface-bg)"
      style={{ aspectRatio: tileAspect(preset.aspect) }}
    >
      <EffectCover
        coverUrl={preset.coverUrl}
        coverKind={preset.coverKind}
        seed={preset.slug}
        label=""
        eager={eager}
      />
      <Link
        href={`/effects/${preset.slug}`}
        aria-label={`${preset.title}: open effect`}
        className={cn("absolute inset-0 z-[1] rounded-lg", FOCUS)}
      />
      <span className="pointer-events-none absolute top-2 left-2 z-[2] inline-flex items-center gap-1 rounded-md bg-black/45 px-1.5 py-0.5 text-[11px] leading-4 font-medium text-white backdrop-blur-md">
        <KindIcon aria-hidden className="size-3" />
        {preset.category}
      </span>
      <div
        className={cn(
          "pointer-events-none absolute inset-0 z-[2] flex flex-col justify-end gap-3 bg-gradient-to-t from-black/75 via-black/10 to-transparent p-3",
          !compact &&
            "motion-reduce:transition-none md:items-center md:justify-center md:bg-black/50 md:bg-none md:opacity-0 md:transition-opacity md:duration-200 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
        )}
      >
        <h3
          className={cn(
            "font-heading leading-tight font-bold tracking-[-0.02em] text-white uppercase",
            compact
              ? "text-sm"
              : "text-base md:text-center md:text-[22px] md:leading-[26px]"
          )}
        >
          {preset.title}
        </h3>
        {compact ? null : (
          <Link
            href={preset.href}
            className="pointer-events-auto hidden h-10 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none md:inline-flex"
          >
            <Sparkles aria-hidden className="size-4" />
            Use effect
          </Link>
        )}
      </div>
    </article>
  )
}
