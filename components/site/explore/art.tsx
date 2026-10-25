import type { Category, Surface } from "@/generation/catalog"
import { siteMediaKey, type HeroFrame } from "@/lib/site/media-keys"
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

/** A model's glow colour as an "r g b" triple (for the fx-card hover glow). */
export function glowOf(seed: string): string {
  const h = hueOf(seed) / 60
  const s = 0.75
  const l = 0.58
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs((h % 2) - 1))
  const [r, g, b] =
    h < 1
      ? [c, x, 0]
      : h < 2
        ? [x, c, 0]
        : h < 3
          ? [0, c, x]
          : h < 4
            ? [0, x, c]
            : h < 5
              ? [x, 0, c]
              : [c, 0, x]
  const m = l - c / 2
  return [r, g, b].map((v) => Math.round((v + m) * 255)).join(" ")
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
          <circle
            className="fx-art-sun"
            cx="210"
            cy="104"
            r="34"
            fill={`url(#${id}-sun)`}
          />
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
          <circle
            className="fx-art-sun"
            cx="250"
            cy="52"
            r="18"
            fill={`url(#${id}-sun)`}
          />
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
      <g className="fx-art-pan" style={{ animationDelay: `-${hue % 16}s` }}>
        <rect width="320" height="180" fill={`url(#${id}-bg)`} />
        <rect width="320" height="180" fill={`url(#${id}-glow)`} />
        <MotifShapes motif={motif} id={id} />
      </g>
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
            className="fx-art-scrub"
            style={{ animationDelay: `-${hue % 6}s` }}
            x="16"
            y="160"
            width="288"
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

/** A seeded PRNG (mulberry32), so the starfield renders the same on server and client. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const STARS = (() => {
  const random = seeded(20261026)
  return Array.from({ length: 170 }, (_, index) => ({
    x: Math.round(random() * 1600),
    y: Math.round(random() ** 1.6 * 600),
    r: Math.round((0.4 + random() ** 3 * 1.6) * 10) / 10,
    o: Math.round((0.35 + random() * 0.65) * 100) / 100,
    twinkle: index % 5 === 0,
    delay: Math.round(random() * 40) / 10,
  }))
})()

/** Glints on the lake: x, y, length (scene units, 1600×900). */
const GLINTS: readonly (readonly [number, number, number])[] = [
  [520, 700, 180],
  [860, 714, 260],
  [640, 736, 140],
  [980, 752, 200],
  [420, 768, 120],
  [760, 790, 220],
  [1100, 806, 160],
]

/** Scene units → % of the 1600×900 stage. */
const px = (x: number) => `${(x / 1600) * 100}%`
const py = (y: number) => `${(y / 900) * 100}%`

/**
 * The Explore hero backdrop: a night scene over a mountain lake on a 16:9
 * stage that covers the hero (container units). The drawing is static SVG
 * without filters; everything that moves (aurora, twinkling stars, glints)
 * is a separate HTML layer animating transform/opacity only, so scrolling
 * never re-rasterizes the scene. The `explore.hero.backdrop` showcase
 * video replaces it once it exists.
 */
export function HeroScene({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "[container-type:size] absolute inset-0 overflow-hidden",
        className
      )}
    >
      <SiteMediaFill mediaKey={siteMediaKey.hero("backdrop")} eager>
        <div className="absolute top-1/2 left-1/2 h-[max(100cqh,56.25cqw)] w-[max(100cqw,177.78cqh)] -translate-x-1/2 -translate-y-1/2">
          <svg viewBox="0 0 1600 900" className="absolute inset-0 size-full">
            <defs>
              <linearGradient id="scene-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#03050b" />
                <stop offset=".45" stopColor="#081330" />
                <stop offset=".7" stopColor="#123a5e" />
              </linearGradient>
              <radialGradient id="scene-band">
                <stop offset="0" stopColor="#dfe8ff" stopOpacity=".16" />
                <stop offset=".5" stopColor="#8b5cf6" stopOpacity=".06" />
                <stop offset="1" stopColor="#8b5cf6" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="1600" height="900" fill="url(#scene-sky)" />
            <ellipse
              cx="860"
              cy="250"
              rx="1000"
              ry="170"
              fill="url(#scene-band)"
              transform="rotate(-16 860 250)"
            />
            <g fill="#fff">
              {STARS.filter((star) => !star.twinkle).map((star, index) => (
                <circle
                  key={index}
                  cx={star.x}
                  cy={star.y}
                  r={star.r}
                  opacity={star.o}
                />
              ))}
            </g>
          </svg>
          {STARS.filter((star) => star.twinkle).map((star, index) => (
            <span
              key={index}
              className="fx-twinkle absolute rounded-full bg-white"
              style={{
                left: px(star.x),
                top: py(star.y),
                width: `${star.r * 2.4}px`,
                height: `${star.r * 2.4}px`,
                animationDelay: `-${star.delay}s`,
              }}
            />
          ))}
          <span
            className="fx-aurora-curtain"
            style={{
              left: px(150),
              top: py(300),
              width: px(1370),
              height: py(330),
            }}
          />
          <span
            className="fx-aurora-curtain fx-aurora-curtain-b"
            style={{
              left: px(380),
              top: py(420),
              width: px(940),
              height: py(210),
            }}
          />
          <svg viewBox="0 0 1600 900" className="absolute inset-0 size-full">
            <defs>
              <radialGradient id="scene-horizon">
                <stop offset="0" stopColor="#1dacd6" stopOpacity=".5" />
                <stop offset="1" stopColor="#1dacd6" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="scene-water" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#0d2a47" />
                <stop offset=".35" stopColor="#06121f" />
                <stop offset="1" stopColor="#020408" />
              </linearGradient>
            </defs>
            <ellipse
              cx="800"
              cy="630"
              rx="820"
              ry="70"
              fill="url(#scene-horizon)"
            />
            <path
              d="M0 640 L120 590 L210 612 L330 548 L440 604 L560 572 L650 610 L760 560 L880 618 L1000 566 L1110 600 L1230 540 L1360 606 L1480 576 L1600 620 V660 H0Z"
              fill="#0b1830"
            />
            <path
              d="M0 660 L90 628 L200 650 L300 610 L420 652 L520 630 L640 662 L780 622 L900 664 L1040 628 L1160 660 L1290 618 L1420 656 L1520 634 L1600 650 V672 H0Z"
              fill="#050b16"
            />
            <rect y="668" width="1600" height="232" fill="url(#scene-water)" />
            <ellipse
              cx="820"
              cy="724"
              rx="600"
              ry="80"
              fill="url(#scene-horizon)"
              opacity=".55"
            />
          </svg>
          {GLINTS.map(([x, y, length], index) => (
            <span
              key={index}
              className="fx-glint absolute rounded-full bg-[#9fe6ff]"
              style={{
                left: px(x),
                top: py(y),
                width: px(length),
                height: index % 2 ? "1.5px" : "2.5px",
                animationDelay: `-${index * 0.7}s`,
              }}
            />
          ))}
        </div>
      </SiteMediaFill>
      <div className="absolute inset-0 bg-[radial-gradient(80%_70%_at_50%_45%,transparent_40%,rgba(0,0,0,0.55)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-(--page-bg)" />
    </div>
  )
}

/** The cards along the bottom of the hero: showcase media, or our art before it exists. */
export const HERO_CARDS = [
  {
    frame: "centre",
    seed: "hero-centre",
    category: "CINEMATIC",
    surface: "video",
    label: "Video",
    title: "Cinematic clips",
    href: "/video",
  },
  {
    frame: "left",
    seed: "hero-left",
    category: "PORTRAIT",
    surface: "image",
    label: "Image",
    title: "Portraits",
    href: "/image",
  },
  {
    frame: "right",
    seed: "hero-right",
    category: "MARKETING",
    surface: "image",
    label: "Image",
    title: "Product shots",
    href: "/image",
  },
] as const satisfies readonly {
  frame: HeroFrame
  seed: string
  category: Category
  surface: Surface
  label: string
  title: string
  href: string
}[]

/** One hero card's picture. */
export function HeroCardArt({ card }: { card: (typeof HERO_CARDS)[number] }) {
  return (
    <SiteMediaFill mediaKey={siteMediaKey.hero(card.frame)} eager>
      <ModelArt
        seed={card.seed}
        category={card.category}
        surface={card.surface}
      />
    </SiteMediaFill>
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
