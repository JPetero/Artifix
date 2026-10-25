import { cn } from "@/lib/utils"

/**
 * The studio template's hero atmosphere (layouts/AGENTS.md part 2): a soft
 * radial glow over a dot field masked to the top centre. The values are
 * `HERO_GLOW`, `HERO_DOTS` and `HERO_DOTS_MASK` of the template's
 * layouts/studio.tsx (removed from Artifix; this is now their only home),
 * plus an optional faint cerulean core.
 */
export const HERO_GLOW =
  "radial-gradient(60% 80% at 50% 0%, rgba(160,164,170,0.14) 0%, rgba(160,164,170,0.05) 42%, transparent 72%)"
export const HERO_DOTS =
  "radial-gradient(rgba(255,255,255,0.2) 1px, transparent 1px)"
export const HERO_DOTS_MASK =
  "radial-gradient(55% 70% at 50% 0%, #000 0%, rgba(0,0,0,0.35) 45%, transparent 75%)"
const BRAND_CORE =
  "radial-gradient(38% 46% at 50% 0%, rgba(29,172,214,0.16) 0%, rgba(29,172,214,0.05) 50%, transparent 78%)"

/** Drifting cerulean, violet and pink light behind the Explore hero (fx-* in site.css). */
export function Aurora({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("fx-aurora", className)}>
      <span className="fx-blob fx-blob-a" />
      <span className="fx-blob fx-blob-b" />
      <span className="fx-blob fx-blob-c" />
    </div>
  )
}

export function Atmosphere({
  className,
  tint = true,
}: {
  className?: string
  /** Adds the faint cerulean core under the neutral glow. */
  tint?: boolean
}) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-x-0 top-0", className)}
    >
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: HERO_DOTS,
          backgroundSize: "14px 14px",
          maskImage: HERO_DOTS_MASK,
          WebkitMaskImage: HERO_DOTS_MASK,
        }}
      />
      {tint ? (
        <div
          className="absolute inset-0"
          style={{ backgroundImage: BRAND_CORE }}
        />
      ) : null}
      <div
        className="absolute inset-0"
        style={{ backgroundImage: HERO_GLOW }}
      />
    </div>
  )
}
