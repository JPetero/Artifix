import type { Category, Surface } from "@/generation/catalog"
import { siteMediaKey } from "@/lib/site/media-keys"
import { cn } from "@/lib/utils"

import { SiteMediaFill } from "../site-media"

/*
 * Our own drawn art (decisions 6.15, 13.16, 13.34): CSS/SVG compositions,
 * no external images. Each slot prefers its showcase media (`site_media`,
 * filled by `pnpm media:showcase` with media made by the app) and falls
 * back to this art, so the site renders before any media exists. Each
 * export has a fixed aspect box, so the swap changes nothing around it.
 */

/** A stable 0–359 hue from a string (FNV-1a), so a model keeps its colours. */
export function hueOf(seed: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0) % 360
}

type Motif =
  | "portrait"
  | "cinematic"
  | "product"
  | "edit"
  | "motion"
  | "design"
  | "landscape"

const MOTIF: Record<Category, Motif> = {
  PORTRAIT: "portrait",
  CHARACTER: "portrait",
  CINEMATIC: "cinematic",
  MARKETING: "product",
  EDIT: "edit",
  MOTION: "motion",
  DESIGN: "design",
  FAST: "landscape",
  GENERAL: "landscape",
}

function MotifShapes({ motif, id }: { motif: Motif; id: string }) {
  switch (motif) {
    case "portrait":
      return (
        <g>
          <ellipse cx="160" cy="210" rx="92" ry="70" fill={`url(#${id}-fg)`} />
          <circle cx="160" cy="92" r="40" fill={`url(#${id}-fg)`} />
          <circle cx="160" cy="92" r="40" fill={`url(#${id}-rim)`} />
        </g>
      )
    case "cinematic":
      return (
        <g>
          <circle cx="210" cy="104" r="34" fill={`url(#${id}-sun)`} />
          <path
            d="M0 128 C60 112 100 118 150 126 S260 118 320 124 V180 H0Z"
            fill={`url(#${id}-fg)`}
          />
          <rect width="320" height="18" fill="#000" fillOpacity=".85" />
          <rect y="162" width="320" height="18" fill="#000" fillOpacity=".85" />
        </g>
      )
    case "product":
      return (
        <g>
          <ellipse
            cx="160"
            cy="152"
            rx="70"
            ry="10"
            fill="#000"
            fillOpacity=".35"
          />
          <rect
            x="132"
            y="56"
            width="56"
            height="96"
            rx="14"
            fill={`url(#${id}-fg)`}
          />
          <rect
            x="146"
            y="38"
            width="28"
            height="22"
            rx="5"
            fill={`url(#${id}-fg)`}
          />
          <rect
            x="132"
            y="56"
            width="56"
            height="96"
            rx="14"
            fill={`url(#${id}-rim)`}
          />
          <rect
            x="142"
            y="94"
            width="36"
            height="22"
            rx="4"
            fill="#fff"
            fillOpacity=".18"
          />
        </g>
      )
    case "edit":
      return (
        <g>
          <path d="M0 0 H176 L144 180 H0Z" fill="#000" fillOpacity=".28" />
          <path
            d="M0 132 C70 112 120 120 170 132 S270 124 320 130 V180 H0Z"
            fill={`url(#${id}-fg)`}
          />
          <line
            x1="176"
            y1="0"
            x2="144"
            y2="180"
            stroke="#fff"
            strokeOpacity=".7"
            strokeWidth="2"
          />
          <circle cx="160" cy="90" r="11" fill="#fff" fillOpacity=".9" />
          <path d="M155 90 h10 M160 85 v10" stroke="#0f1113" strokeWidth="2" />
        </g>
      )
    case "motion":
      return (
        <g fill="none" strokeLinecap="round">
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              d={`M${40 + i * 6} ${150 - i * 18} C 120 ${120 - i * 18}, 180 ${170 - i * 18}, ${280 - i * 4} ${96 - i * 14}`}
              stroke="#fff"
              strokeOpacity={0.12 + i * 0.08}
              strokeWidth={2 + i}
            />
          ))}
          <circle cx="262" cy="44" r="14" fill={`url(#${id}-fg)`} />
        </g>
      )
    case "design":
      return (
        <g>
          <rect
            x="54"
            y="38"
            width="88"
            height="88"
            rx="18"
            fill={`url(#${id}-fg)`}
          />
          <circle cx="200" cy="80" r="44" fill="#fff" fillOpacity=".14" />
          <path
            d="M170 150 L214 74 L258 150Z"
            fill={`url(#${id}-fg)`}
            fillOpacity=".8"
          />
        </g>
      )
    default:
      return (
        <g>
          <path
            d="M0 120 L70 70 L120 104 L190 46 L320 128 V180 H0Z"
            fill={`url(#${id}-fg)`}
          />
          <path
            d="M0 146 C80 132 140 140 200 148 S290 140 320 146 V180 H0Z"
            fill="#000"
            fillOpacity=".35"
          />
          <circle cx="250" cy="52" r="18" fill={`url(#${id}-sun)`} />
        </g>
      )
  }
}

/**
 * 16:9 placeholder for a model card: a colour field from the model id, a
 * motif from its category, and (for video) a scrubber bar.
 */
export function ModelArt({
  seed,
  category,
  surface,
  className,
}: {
  seed: string
  category: Category
  surface: Surface
  className?: string
}) {
  const hue = hueOf(seed)
  const id = `art-${seed.replace(/[^a-z0-9]/gi, "")}`
  const motif = MOTIF[category]
  return (
    <svg
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      className={cn("block size-full", className)}
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 70% 34%)`} />
          <stop offset=".55" stopColor={`hsl(${(hue + 40) % 360} 60% 16%)`} />
          <stop offset="1" stopColor={`hsl(${(hue + 80) % 360} 55% 8%)`} />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx=".3" cy=".2" r=".8">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-fg`} x1="0" y1="0" x2="0" y2="1">
          <stop
            offset="0"
            stopColor={`hsl(${(hue + 200) % 360} 70% 70%)`}
            stopOpacity=".95"
          />
          <stop
            offset="1"
            stopColor={`hsl(${(hue + 230) % 360} 60% 24%)`}
            stopOpacity=".95"
          />
        </linearGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset=".4" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}-sun`}>
          <stop offset="0" stopColor="#fff" stopOpacity=".95" />
          <stop
            offset="1"
            stopColor={`hsl(${(hue + 30) % 360} 90% 70%)`}
            stopOpacity=".6"
          />
        </radialGradient>
      </defs>
      <rect width="320" height="180" fill={`url(#${id}-bg)`} />
      <rect width="320" height="180" fill={`url(#${id}-glow)`} />
      <MotifShapes motif={motif} id={id} />
      {surface === "video" ? (
        <g>
          <rect
            x="16"
            y="160"
            width="288"
            height="3"
            rx="1.5"
            fill="#fff"
            fillOpacity=".25"
          />
          <rect
            x="16"
            y="160"
            width={96 + (hue % 120)}
            height="3"
            rx="1.5"
            fill="#fff"
            fillOpacity=".9"
          />
        </g>
      ) : null}
    </svg>
  )
}

/**
 * The hero's three-frame composition (after the template's hero): showcase
 * media per frame once `pnpm media:showcase` has run, our drawn art before.
 */
export function HeroArt({ className }: { className?: string }) {
  const frames = [
    {
      seed: "hero-left",
      category: "PORTRAIT" as const,
      surface: "image" as const,
    },
    {
      seed: "hero-centre",
      category: "CINEMATIC" as const,
      surface: "video" as const,
    },
    {
      seed: "hero-right",
      category: "MARKETING" as const,
      surface: "image" as const,
    },
  ]
  return (
    <div
      aria-hidden
      className={cn(
        "relative h-[132px] w-[420px] max-w-[calc(100vw-2rem)] md:h-[168px] md:w-[540px]",
        className
      )}
    >
      <div className="absolute top-4 left-0 h-[108px] w-[40%] -rotate-6 overflow-hidden rounded-2xl opacity-80 shadow-[0_8px_24px_rgba(0,0,0,0.35)] md:h-[138px]">
        <SiteMediaFill mediaKey={siteMediaKey.hero("left")} eager>
          <ModelArt {...frames[0]} />
        </SiteMediaFill>
        <span className="absolute inset-0 bg-black/20" />
      </div>
      <div className="absolute top-4 right-0 h-[108px] w-[40%] rotate-6 overflow-hidden rounded-2xl opacity-80 shadow-[0_8px_24px_rgba(0,0,0,0.35)] md:h-[138px]">
        <SiteMediaFill mediaKey={siteMediaKey.hero("right")} eager>
          <ModelArt {...frames[2]} />
        </SiteMediaFill>
        <span className="absolute inset-0 bg-black/20" />
      </div>
      <div className="absolute top-0 left-1/2 z-[1] h-[132px] w-[50%] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/10 shadow-[0_12px_32px_rgba(0,0,0,0.45)] md:h-[168px]">
        <SiteMediaFill mediaKey={siteMediaKey.hero("centre")} eager>
          <ModelArt {...frames[1]} />
        </SiteMediaFill>
      </div>
    </div>
  )
}

/** Background for the sign-up block: a wide field with a soft figure. */
export function SignUpArt({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("absolute inset-0", className)}>
      <SiteMediaFill mediaKey={siteMediaKey.signUp()}>
        <ModelArt seed="signup-block" category="PORTRAIT" surface="image" />
      </SiteMediaFill>
    </div>
  )
}
