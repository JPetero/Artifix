/* eslint-disable @next/next/no-img-element -- published media and preset covers come from our storage; no image proxy. */
import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import {
  ArrowUpRight,
  Clapperboard,
  Coins,
  Film,
  Image as ImageIcon,
  Move,
  Sparkles,
  Users,
  WandSparkles,
  type LucideIcon,
} from "lucide-react"

import type { Badge } from "@/generation/catalog"
import type { FeaturedModel } from "@/lib/site/explore"
import { PLACEHOLDER_COVER_PREFIX } from "@/lib/presets/types"
import { siteMediaKey } from "@/lib/site/media-keys"
import type { NavMenus } from "@/lib/site/nav-menus"
import type { CommunityTeaserItem, EffectStripItem } from "@/lib/site/server"
import { cn } from "@/lib/utils"

import { MenuIcon } from "../nav-icons"
import { SiteMediaFill } from "../site-media"
import { glowOf, HERO_CARDS, HeroCardArt, HeroScene, ModelArt } from "./art"
import { HoverVideo, SignUpBlock } from "./explore-client"

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

/** Section title row: uppercase display title, one-line subtitle, optional link. */
function SectionHeader({
  id,
  title,
  subtitle,
  action,
}: {
  id: string
  title: string
  subtitle: string
  action?: { href: string; label: string }
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-4">
      <div className="flex flex-col gap-1">
        <span
          aria-hidden
          className="mb-1 h-[3px] w-10 rounded-full bg-gradient-to-r from-[#1dacd6] via-[#8b5cf6] to-[#ec4899]"
        />
        <h2
          id={id}
          className="font-heading text-[16px] leading-6 font-bold tracking-[-0.02em] uppercase md:text-[28px] md:leading-8"
        >
          {title}
        </h2>
        <p className="text-sm leading-5 font-normal text-muted-foreground">
          {subtitle}
        </p>
      </div>
      {action ? (
        <Link
          href={action.href}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-white/5 px-3 text-sm leading-5 font-semibold text-foreground transition-colors hover:bg-white/10",
            FOCUS
          )}
        >
          {action.label}
          <ArrowUpRight aria-hidden className="size-4" />
        </Link>
      ) : null}
    </div>
  )
}

/**
 * Hero (brief §9 routes row): a full-bleed night scene (or the backdrop
 * showcase video), the headline, two CTAs, a row of cards over the scene's
 * foot, then a model ticker.
 */
export function ExploreHero({
  modelCount,
  modelNames,
}: {
  modelCount: number
  modelNames: string[]
}) {
  return (
    <section
      aria-labelledby="explore-title"
      className="relative overflow-hidden"
    >
      <HeroScene />
      <div className="relative mx-auto flex min-h-[560px] w-full max-w-[1440px] flex-col items-center justify-center gap-6 px-4 pt-16 pb-10 text-center md:min-h-[min(78vh,760px)] md:gap-7 md:pt-24 md:pb-14">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/30 px-3 py-1 text-xs leading-5 font-medium text-white backdrop-blur-md md:text-sm">
          <Sparkles aria-hidden className="size-3.5 text-[#1dacd6]" />
          {modelCount} AI models, one studio
        </p>
        <h1
          id="explore-title"
          className="fx-hero-title max-w-[1100px] font-heading text-[44px] leading-[44px] font-bold tracking-[-0.045em] text-white uppercase sm:text-[56px] sm:leading-[56px] md:text-[84px] md:leading-[80px] xl:text-[104px] xl:leading-[96px]"
        >
          Describe it.
          <br />
          <span className="fx-hero-accent">Watch it come alive.</span>
        </h1>
        <p className="max-w-[620px] text-base leading-6 text-white/80 md:text-lg md:leading-7">
          Turn a sentence or a single photo into cinematic video and images.
          Every model shares one credit balance, and everything you make lands
          in one library.
        </p>
        <div className="flex w-full flex-col items-stretch justify-center gap-3 pt-1 sm:w-auto sm:flex-row sm:items-center">
          <Link
            href="/video"
            className={cn(
              "fx-cta inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary px-7 text-[17px] leading-6 font-semibold tracking-[-0.3px] text-primary-foreground transition-[filter] hover:brightness-110 active:brightness-90",
              FOCUS
            )}
          >
            <Sparkles aria-hidden className="size-5" />
            Start creating
          </Link>
          <Link
            href="/effects"
            className={cn(
              "inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-7 text-[17px] leading-6 font-semibold tracking-[-0.3px] text-white backdrop-blur-md transition-colors hover:border-white/30 hover:bg-black/45",
              FOCUS
            )}
          >
            <WandSparkles aria-hidden className="size-5" />
            Explore effects
          </Link>
        </div>
      </div>
      <ul className="relative mx-auto grid w-full max-w-[1240px] grid-cols-2 gap-3 px-4 pb-8 md:grid-cols-4 md:gap-4">
        <li className="col-span-2 md:col-span-1">
          <Link
            href="/pricing"
            className={cn("group flex h-full rounded-2xl", FOCUS)}
          >
            <span className="fx-card flex w-full flex-col justify-between gap-6 rounded-2xl border border-white/10 bg-black/45 p-5 text-left backdrop-blur-xl md:min-h-[176px]">
              <span className="flex size-9 items-center justify-center rounded-xl bg-[#1dacd6] text-[#06121f] shadow-[0_6px_16px_-6px_rgba(29,172,214,0.9)]">
                <Coins aria-hidden className="size-[18px]" />
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-heading text-[22px] leading-6 font-bold tracking-[-0.03em] text-white uppercase">
                  One credit balance.
                </span>
                <span className="text-sm leading-5 text-white/70">
                  Every model spends the same credits. See plans
                  <ArrowUpRight
                    aria-hidden
                    className="ml-0.5 inline size-3.5 align-[-2px]"
                  />
                </span>
              </span>
            </span>
          </Link>
        </li>
        {HERO_CARDS.map((card, index) => (
          <li key={card.frame} className={cn(index === 2 && "hidden md:block")}>
            <Link
              href={card.href}
              className={cn("group flex h-full rounded-2xl", FOCUS)}
            >
              <span
                className="fx-card fx-grain relative block aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/10 bg-(--surface-bg) md:aspect-auto md:min-h-[176px]"
                style={{ "--fx-glow": glowOf(card.seed) } as CSSProperties}
              >
                <HeroCardArt card={card} />
                <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-lg bg-black/40 px-2 py-0.5 text-[11px] leading-5 font-medium text-white backdrop-blur-md">
                  {card.surface === "video" ? (
                    <Clapperboard aria-hidden className="size-3" />
                  ) : (
                    <ImageIcon aria-hidden className="size-3" />
                  )}
                  {card.label}
                </span>
                <span className="absolute bottom-3 left-3 font-heading text-base leading-5 font-bold tracking-[-0.02em] text-white uppercase md:text-lg">
                  {card.title}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {modelNames.length > 0 ? (
        <div aria-hidden className="fx-marquee relative overflow-hidden pb-8">
          <div className="fx-marquee-track">
            {[0, 1].map((copy) => (
              <span key={copy} className="flex shrink-0 items-center">
                {modelNames.map((name, index) => (
                  <span
                    key={`${index}-${name}`}
                    className="flex items-center gap-6 pr-6 font-heading text-sm leading-6 font-bold tracking-[-0.01em] whitespace-nowrap text-white/35 uppercase md:text-base"
                  >
                    {name}
                    <span className="size-1 rounded-full bg-[#1dacd6]/70" />
                  </span>
                ))}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  )
}

/** Accent colours ("r g b") the tool cards cycle through. */
const TOOL_ACCENTS = [
  "29 172 214",
  "139 92 246",
  "236 72 153",
  "245 158 11",
  "163 230 53",
  "56 189 248",
]

const BADGE_CLASS: Partial<Record<Badge, string>> = {
  TOP: "bg-[#E0004E] text-white",
  NEW: "bg-primary text-primary-foreground",
  AUDIO: "bg-white/90 text-[#131517]",
  "4K": "bg-black/60 text-white backdrop-blur",
  FAST: "bg-black/60 text-white backdrop-blur",
}

/** Featured model carousel (ui-inventory §4.1.1 card pattern), from the catalog. */
export function FeaturedModels({ models }: { models: FeaturedModel[] }) {
  if (models.length === 0) return null
  return (
    <section aria-labelledby="featured-title" className="flex flex-col gap-5">
      <SectionHeader
        id="featured-title"
        title="Top models"
        subtitle="The models people reach for first. Open one to start generating."
      />
      <ul className="site-rail flex scroll-px-4 gap-5 overflow-x-auto px-4 pb-1">
        {models.map((model) => (
          <li
            key={model.id}
            className="w-[312px] shrink-0 md:w-[400px] xl:w-[512px]"
          >
            <Link
              href={model.href}
              className={cn("group flex flex-col gap-3 rounded-lg", FOCUS)}
            >
              <figure
                className="fx-card fx-grain relative aspect-video overflow-hidden rounded-lg bg-(--surface-bg) shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] group-active:brightness-[.6]"
                style={{ "--fx-glow": glowOf(model.id) } as CSSProperties}
              >
                <SiteMediaFill
                  mediaKey={siteMediaKey.model(model.family)}
                  className="transition-transform duration-300 ease-out group-hover:scale-[1.02] motion-reduce:transition-none"
                >
                  <ModelArt
                    seed={model.id}
                    category={model.category}
                    surface={model.surface}
                    className="transition-transform duration-300 ease-out group-hover:scale-[1.02] motion-reduce:transition-none"
                  />
                </SiteMediaFill>
                <span className="absolute top-2 left-2 flex gap-1">
                  {model.badges
                    .filter((badge) => BADGE_CLASS[badge])
                    .map((badge) => (
                      <span
                        key={badge}
                        className={cn(
                          "-skew-x-12 rounded px-1.5 font-heading text-[10px] leading-4 font-bold uppercase",
                          BADGE_CLASS[badge]
                        )}
                      >
                        {badge}
                      </span>
                    ))}
                </span>
                <span className="absolute right-2 bottom-3 flex size-9 items-center justify-center rounded-xl bg-black/40 backdrop-blur-[40px]">
                  <MenuIcon icon={model.icon} className="size-5" />
                </span>
              </figure>
              <span className="flex flex-col gap-0.5 px-0.5">
                <span className="flex items-center gap-1.5 font-heading text-[16px] leading-6 font-bold tracking-[-0.04em] uppercase transition-colors group-hover:text-primary">
                  <span className="truncate">{model.title}</span>
                  <ArrowUpRight
                    aria-hidden
                    className="size-4 shrink-0 -translate-x-1 opacity-0 transition-[opacity,translate] duration-200 group-hover:translate-x-0 group-hover:opacity-100 motion-reduce:transition-none"
                  />
                </span>
                <span className="line-clamp-2 text-[12px] leading-[18px] text-muted-foreground xl:text-[14px] xl:leading-5">
                  {model.description}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

type Tool = {
  title: string
  description: string
  href: string
  icon: LucideIcon
}

/** The tool cards: features we ship, linked to their pages. */
export function toolCards(menus: NavMenus): Tool[] {
  const find = (surface: "image" | "video", id: string) =>
    menus[surface].features.find((row) => row.id === id)?.href
  const tools: (Tool | null)[] = [
    {
      title: "Create image",
      description: "From a prompt or your references",
      href: "/image",
      icon: ImageIcon,
    },
    {
      title: "Create video",
      description: "Clips with sound, up to 30 s",
      href: "/video",
      icon: Clapperboard,
    },
    find("video", "edit-video")
      ? {
          title: "Edit video",
          description: "Change footage without reshooting",
          href: find("video", "edit-video")!,
          icon: Film,
        }
      : null,
    find("video", "motion-control")
      ? {
          title: "Motion control",
          description: "Move a character like a reference clip",
          href: find("video", "motion-control")!,
          icon: Move,
        }
      : null,
    {
      title: "Effects",
      description: "One-click looks and motion presets",
      href: "/effects",
      icon: WandSparkles,
    },
    {
      title: "Community",
      description: "See what people are making",
      href: "/community",
      icon: Users,
    },
  ]
  return tools.filter((tool): tool is Tool => tool !== null)
}

/** Sign-up block (signed out) beside the 3×2 tool grid (ui-inventory §4.1.2). */
export function ToolsRow({
  tools,
  signedIn,
  modelCount,
}: {
  tools: Tool[]
  signedIn: boolean
  modelCount: number
}) {
  return (
    <section
      aria-label="Tools"
      className="flex flex-col gap-3 px-4 lg:flex-row lg:gap-5"
    >
      {signedIn ? null : (
        <SignUpBlock
          modelCount={modelCount}
          className="lg:w-[48%] lg:max-w-160 lg:shrink-0"
        />
      )}
      <ul
        className={cn(
          "grid flex-1 auto-rows-fr grid-cols-2 gap-2 lg:gap-3",
          signedIn ? "md:grid-cols-3 xl:grid-cols-6" : "lg:grid-cols-3"
        )}
      >
        {tools.map((tool, index) => (
          <li key={tool.title} className="min-w-0">
            <Link
              href={tool.href}
              className={cn("group flex h-full rounded-2xl", FOCUS)}
            >
              <span
                className="fx-card flex min-h-[126px] w-full flex-col justify-between gap-4 overflow-hidden rounded-2xl border border-white/5 bg-(--surface-strong) p-3.5"
                style={
                  {
                    "--fx-glow": TOOL_ACCENTS[index % TOOL_ACCENTS.length],
                    backgroundImage:
                      "radial-gradient(90% 80% at 100% 0%, rgb(var(--fx-glow) / 0.22), transparent 70%)",
                  } as CSSProperties
                }
              >
                <span
                  aria-hidden
                  className="flex size-9 items-center justify-center rounded-xl text-white shadow-[0_6px_16px_-6px_rgb(var(--fx-glow)/0.9)] transition-transform duration-300 group-hover:scale-110 motion-reduce:transition-none"
                  style={{
                    backgroundImage:
                      "linear-gradient(135deg, rgb(var(--fx-glow)), rgb(var(--fx-glow) / 0.55))",
                  }}
                >
                  <tool.icon className="size-[18px]" />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm leading-5 font-semibold text-foreground">
                    {tool.title}
                  </span>
                  <span className="text-[14px] leading-5 text-muted-foreground lg:text-[12px] lg:leading-[18px]">
                    {tool.description}
                  </span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Media({
  url,
  kind,
  label,
}: {
  url: string
  kind: "image" | "video"
  label: string
}) {
  return kind === "video" ? (
    <HoverVideo src={url} label={label} />
  ) : (
    <img
      src={url}
      alt={label}
      loading="lazy"
      decoding="async"
      className="block size-full object-cover"
    />
  )
}

/** Effects strip: active presets from the `presets` collection; hidden when there are none. */
export function EffectsStrip({ items }: { items: EffectStripItem[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="effects-title" className="flex flex-col gap-5">
      <SectionHeader
        id="effects-title"
        title="Effects"
        subtitle="One-click presets for your own photos and clips."
        action={{ href: "/effects", label: "View all effects" }}
      />
      <ul className="site-rail flex scroll-px-4 gap-2 overflow-x-auto px-4 pb-1">
        {items.map((item) => (
          <li key={item.slug} className="w-[176px] shrink-0 md:w-[228px]">
            <Link
              href={`/effects/${item.slug}`}
              className={cn("group flex flex-col gap-2 rounded-xl", FOCUS)}
            >
              <span className="fx-card relative block aspect-[3/4] overflow-hidden rounded-xl bg-(--surface-bg)">
                <SiteMediaFill
                  mediaKey={
                    item.coverUrl.startsWith(PLACEHOLDER_COVER_PREFIX)
                      ? siteMediaKey.effect(item.slug)
                      : undefined
                  }
                >
                  <Media
                    url={item.coverUrl}
                    kind={item.coverKind}
                    label={item.title}
                  />
                </SiteMediaFill>
                <span className="absolute top-2 left-2 rounded-md bg-black/40 px-1.5 py-0.5 text-[10px] leading-[14px] font-medium text-white backdrop-blur-[12px]">
                  {item.category}
                </span>
              </span>
              <span className="truncate px-0.5 text-sm leading-5 font-semibold transition-colors group-hover:text-primary">
                {item.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Community teaser: the newest published generations; hidden when there are none. */
export function CommunityTeaser({ items }: { items: CommunityTeaserItem[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="community-title" className="flex flex-col gap-5">
      <SectionHeader
        id="community-title"
        title="From the community"
        subtitle="The latest generations people chose to publish."
        action={{ href: "/community", label: "View all" }}
      />
      <ul className="columns-2 gap-2 px-4 lg:columns-3 xl:columns-4">
        {items.map((item) => (
          <li key={item.id} className="mb-2 break-inside-avoid">
            <Link
              href={`/g/${item.id}`}
              className={cn(
                "group relative block overflow-hidden rounded-xl bg-(--surface-bg)",
                FOCUS
              )}
              style={{
                aspectRatio:
                  item.width && item.height
                    ? `${item.width} / ${item.height}`
                    : "1 / 1",
              }}
            >
              <Media url={item.url} kind={item.kind} label={item.caption} />
              <span className="pointer-events-none absolute inset-0 flex items-start bg-gradient-to-b from-black/60 to-black/20 p-2 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                <span className="rounded-full bg-black/30 px-2.5 py-1 text-xs leading-4 font-medium text-white backdrop-blur-[12px]">
                  {item.modelLabel}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** "All models" chip cloud (ui-inventory §4.1.7), every picker entry. */
export function ModelChips({
  chips,
}: {
  chips: { id: string; label: string; href: string }[]
}) {
  if (chips.length === 0) return null
  return (
    <section
      aria-labelledby="models-title"
      className="flex flex-col items-center gap-8 px-4 py-10 md:py-20"
    >
      <h2
        id="models-title"
        className="text-center font-heading text-[28px] leading-9 font-bold tracking-[-0.03em] uppercase md:text-[48px] md:leading-[56px]"
      >
        Every model, one studio
      </h2>
      <ul className="flex max-w-[1100px] flex-wrap justify-center gap-2">
        {chips.map((chip) => (
          <li key={chip.id}>
            <Link
              href={chip.href}
              className={cn(
                "inline-flex h-8 items-center rounded-full bg-(--surface-bg) px-3 text-base leading-6 font-medium tracking-[-0.01em] text-muted-foreground transition-colors hover:bg-(--surface-strong) hover:text-foreground md:rounded-lg",
                FOCUS
              )}
            >
              {chip.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Vertical rhythm wrapper for the Explore blocks. */
export function ExploreStack({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-10 pb-6 md:gap-14">
      {children}
    </div>
  )
}
