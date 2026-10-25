/* eslint-disable @next/next/no-img-element -- published media is served from our storage; no image proxy. */
"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Images, Play } from "lucide-react"

import {
  useMediaVisibility,
  usePrefersReducedMotion,
} from "@/components/effects/hooks"
import type { CommunityItem } from "@/lib/community/types"

/** Row height of the justified rows, per breakpoint (CSS var `--row-h`). */
const ROW_CLASS = "[--row-h:150px] sm:[--row-h:200px] lg:[--row-h:260px]"

/** Width / height kept between 0.5 and 2.4 so no tile becomes a sliver. */
function displayAspect(aspect: number): number {
  return Math.min(2.4, Math.max(0.5, aspect || 1))
}

/**
 * Justified rows without JavaScript layout (brief §9 "justified gallery"):
 * each tile's flex basis is its aspect × the row height and it grows by its
 * aspect, so every full row fills the width at the same height; the filler
 * keeps the last row at its natural height. Tiles keep fixed aspect boxes,
 * so nothing shifts as media loads, and appending a page only reflows the
 * last row.
 */
export function JustifiedRows({
  items,
  label,
}: {
  items: CommunityItem[]
  label: string
}) {
  return (
    <ul aria-label={label} className={`flex flex-wrap gap-1.5 ${ROW_CLASS}`}>
      {items.map((item, n) => (
        <li
          key={item.id}
          className="relative min-w-0"
          style={{
            flexGrow: displayAspect(item.aspect),
            flexBasis: `calc(var(--row-h) * ${displayAspect(item.aspect)})`,
          }}
        >
          <CommunityTile item={item} eager={n < 8} />
        </li>
      ))}
      <li aria-hidden className="h-0 grow-[1000]" />
    </ul>
  )
}

/**
 * One published generation: the media at its aspect, opening `/g/[id]`.
 * Videos mount near the viewport, stay mounted, and play muted while hovered
 * or focused (never with reduced motion). Hover shows the model and author.
 */
export function CommunityTile({
  item,
  eager = false,
}: {
  item: CommunityItem
  eager?: boolean
}) {
  const box = useRef<HTMLAnchorElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const { near } = useMediaVisibility(box, "600px")
  const reduced = usePrefersReducedMotion()
  const [active, setActive] = useState(false)
  const isVideo = item.cover.kind === "video"
  const label = item.prompt.trim() || `Made with ${item.modelLabel}`

  useEffect(() => {
    const node = video.current
    if (!node) return
    if (active && !reduced) void node.play()?.catch(() => undefined)
    else {
      node.pause()
      try {
        node.currentTime = 0
      } catch {}
    }
  }, [active, reduced, near])

  return (
    <Link
      ref={box}
      href={`/g/${item.id}`}
      aria-label={`Open: ${label}`}
      className="group relative block w-full overflow-hidden rounded-lg bg-(--surface-bg) outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      style={{ aspectRatio: displayAspect(item.aspect) }}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      {isVideo ? (
        near || eager ? (
          <video
            ref={video}
            className="absolute inset-0 size-full object-cover"
            src={item.cover.url}
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden
          />
        ) : null
      ) : (
        <img
          src={item.cover.url}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          className="absolute inset-0 size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
      )}
      <span className="pointer-events-none absolute top-2 right-2 flex gap-1">
        {item.outputCount > 1 ? (
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-black/45 px-2 text-[11px] font-medium text-white backdrop-blur-md">
            <Images aria-hidden className="size-3" />
            {item.outputCount}
          </span>
        ) : null}
        {isVideo ? (
          <span className="inline-flex size-6 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md">
            <Play aria-hidden className="size-3 fill-current" />
          </span>
        ) : null}
      </span>
      <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/60 to-transparent p-2 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-black/35 py-0.5 pr-2.5 pl-0.5 text-xs leading-4 font-medium text-white backdrop-blur-md">
          <span
            aria-hidden
            className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white/20 text-[10px] font-semibold"
          >
            {item.author.initial}
          </span>
          <span className="truncate">{item.author.handle}</span>
        </span>
        <span className="truncate rounded-full bg-black/35 px-2 py-0.5 text-[11px] leading-4 text-white/85 backdrop-blur-md">
          {item.modelLabel}
        </span>
      </span>
    </Link>
  )
}
