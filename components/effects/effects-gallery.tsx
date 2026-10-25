import Link from "next/link"
import { Sparkles } from "lucide-react"

import { ScreenEmptyState } from "@/components/studio/screen-empty-state"
import type { PresetView } from "@/lib/presets/types"
import { cn } from "@/lib/utils"

import { COVER_IMAGES } from "./cover-images"
import { EffectTile, tileAspect } from "./effect-tile"

const CHIP =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm leading-5 font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

/**
 * The Effects gallery (brief §9, ui-inventory §4.5.1): hero, category filter
 * chips (our own addition: the live chips are effect links), then the
 * looping covers in justified rows. Filtering is a link (`?category=`), so
 * it works without JavaScript and can be shared.
 */
export function EffectsGallery({
  presets,
  categories,
  activeCategory,
  total,
}: {
  presets: PresetView[]
  categories: { key: string; label: string; count: number }[]
  activeCategory?: string
  total: number
}) {
  return (
    <div className="flex w-full flex-col gap-6 pb-10 md:gap-8">
      <header className="flex flex-col items-start gap-3 px-4 pt-6 md:items-center md:px-8 md:pt-12 md:text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs leading-4 font-semibold tracking-wide text-muted-foreground uppercase">
          <Sparkles aria-hidden className="size-3.5" />
          {total === 1 ? "1 effect" : `${total} effects`}
        </span>
        <h1 className="font-heading text-[32px] leading-9 font-bold tracking-[-0.04em] uppercase md:text-[72px] md:leading-[76px]">
          Effects
        </h1>
        <p className="max-w-[560px] text-sm leading-5 text-muted-foreground md:text-base md:leading-6">
          One-click presets for camera moves, cinematic looks, product shots,
          portraits and styles. Pick one, add your photo or a few words, and
          generate.
        </p>
      </header>

      {categories.length > 1 ? (
        <nav aria-label="Effect categories" className="w-full">
          <ul className="site-rail flex gap-2 overflow-x-auto px-4 md:flex-wrap md:justify-center md:overflow-visible md:px-8">
            <li>
              <CategoryChip
                href="/effects"
                label="All"
                count={total}
                active={!activeCategory}
              />
            </li>
            {categories.map((category) => (
              <li key={category.key}>
                <CategoryChip
                  href={`/effects?category=${category.key}`}
                  label={category.label}
                  count={category.count}
                  active={activeCategory === category.key}
                />
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      {presets.length === 0 ? (
        <ScreenEmptyState
          className="min-h-[420px]"
          images={COVER_IMAGES}
          title={
            activeCategory ? "No effects in this category" : "No effects yet"
          }
          description={
            activeCategory
              ? "Try another category, or browse every effect."
              : "Effects appear here once they are published. Meanwhile, start from a model in the Image or Video generator."
          }
          action={
            activeCategory ? (
              <Link
                href="/effects"
                className="inline-flex h-9 items-center rounded-[10px] bg-white/10 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Clear filter
              </Link>
            ) : (
              <Link
                href="/video"
                className="inline-flex h-9 items-center rounded-[10px] bg-white/10 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Open the video generator
              </Link>
            )
          }
        />
      ) : (
        // Justified rows in admin order (left to right, row by row): each
        // tile's basis is its aspect × the row height and it grows by its
        // aspect, so a full row shares one height; the filler keeps the
        // last row at its natural size.
        <section aria-labelledby="effects-grid-title">
          {/* Tiles carry h3 titles; this keeps the heading order h1 → h2 → h3. */}
          <h2 id="effects-grid-title" className="sr-only">
            {(activeCategory &&
              categories.find((c) => c.key === activeCategory)?.label) ||
              "All"}{" "}
            effects
          </h2>
          <ul className="flex flex-wrap gap-2 px-4 [--row-h:140px] sm:[--row-h:220px] md:px-5 lg:[--row-h:280px]">
            {presets.map((preset, n) => (
              <li
                key={preset.slug}
                className="min-w-0"
                style={{
                  flexGrow: tileAspect(preset.aspect),
                  flexBasis: `calc(var(--row-h) * ${tileAspect(preset.aspect)})`,
                }}
              >
                <EffectTile preset={preset} eager={n < 6} />
              </li>
            ))}
            <li aria-hidden className="h-0 grow-[1000]" />
          </ul>
        </section>
      )}
    </div>
  )
}

function CategoryChip({
  href,
  label,
  count,
  active,
}: {
  href: string
  label: string
  count: number
  active: boolean
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        CHIP,
        active
          ? "border-transparent bg-white text-[#0b0b0b]"
          : "border-white/10 bg-white/[0.02] text-foreground hover:bg-white/8"
      )}
    >
      {label}
      <span
        className={cn(
          "text-xs tabular-nums",
          active ? "text-black/55" : "text-muted-foreground"
        )}
      >
        {count}
      </span>
    </Link>
  )
}
