/* eslint-disable @next/next/no-img-element */
"use client"

import { memo, useEffect, useRef, useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import { AudioLines, Check, Copy, Download, Share2, Trash2 } from "lucide-react"

import {
  GenerationTile,
  type CardAction,
} from "@/components/studio/generation-card"
import type { GenerationDetailRow } from "@/components/studio/generation-detail"
import { cn } from "@/lib/utils"

import type { TileRect } from "./justified-engine"
import type { GalleryItem, LoadTier } from "./gallery-types"

/**
 * One gallery tile, absolutely positioned at the engine-computed rect.
 * Mounted media stays mounted while scrolling so finished generations never
 * flash back to placeholders.
 */
export interface GalleryTileProps {
  item: GalleryItem
  rect: TileRect
  top: number
  tier: LoadTier
  reducedMotion: boolean
  onDelete?: (item: GalleryItem) => void
  /** Replaces the default rail (and adds one to failed tiles). */
  tileActions?: (item: GalleryItem) => CardAction[]
  /** Lightbox rows and footer for a ready tile. */
  tileDetail?: (item: GalleryItem) => TileDetail
  /** The status pill of a generating tile (e.g. with the elapsed time). */
  generatingLabel?: (item: GalleryItem) => ReactNode
  /** Selection mode: finished tiles toggle instead of opening (Assets bulk actions). */
  selection?: TileSelection
}

export type TileDetail = {
  rows?: GenerationDetailRow[]
  actions?: ReactNode
}

/**
 * Multi-select (backward-compatible addition for /assets). Selection is by
 * generation (`runId`), so every tile of an image batch selects together.
 * While set, ready and failed tiles show a check and a click toggles them.
 */
export type TileSelection = {
  selected: ReadonlySet<string>
  onToggle: (item: GalleryItem) => void
}

function SelectionOverlay({
  item,
  selection,
}: {
  item: GalleryItem
  selection: TileSelection
}) {
  const selected = selection.selected.has(item.runId)
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`Select: ${item.alt || item.modelLabel}`}
      className={cn(
        "absolute inset-0 z-[3] cursor-pointer rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
        selected
          ? "bg-black/25 ring-2 ring-primary ring-inset"
          : "hover:bg-black/15"
      )}
      onClick={() => selection.onToggle(item)}
    >
      <span
        aria-hidden
        className={cn(
          "absolute top-2 left-2 flex size-6 items-center justify-center rounded-full border-2",
          selected
            ? "border-primary bg-primary text-primary-foreground"
            : "border-white/80 bg-black/30"
        )}
      >
        {selected ? <Check className="size-3.5" strokeWidth={3} /> : null}
      </span>
    </button>
  )
}

function rectStyle(rect: TileRect, top: number): CSSProperties {
  return { left: rect.x, top, width: rect.width, height: rect.height }
}

async function copyText(text: string) {
  await navigator.clipboard?.writeText(text)
}

function Placeholder() {
  return <span className="absolute inset-0 bg-card" aria-hidden="true" />
}

function StillMedia({ item, tier }: { item: GalleryItem; tier: LoadTier }) {
  return (
    <>
      <Placeholder />
      <img
        className="absolute inset-0 size-full object-cover"
        src={item.src}
        alt={item.alt}
        loading={tier === "full" ? "eager" : "lazy"}
        decoding="async"
      />
    </>
  )
}

/** An audio result: a waveform mark and the native player (decision 13.21). */
function AudioMedia({ item }: { item: GalleryItem }) {
  return (
    <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card p-3">
      <AudioLines className="size-8 text-q-icon-secondary" aria-hidden />
      <audio
        className="relative z-[2] w-full max-w-64"
        src={item.audioSrc}
        controls
        preload="none"
        aria-label={`Play: ${item.alt}`}
      />
    </span>
  )
}

/** Poster by default; plays muted on hover/focus; honours reduced motion. */
function HoverVideo({
  item,
  tier,
  playing,
  reducedMotion,
}: {
  item: GalleryItem
  tier: LoadTier
  playing: boolean
  reducedMotion: boolean
}) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const [loaded, setLoaded] = useState(false)
  const active = playing && !reducedMotion
  const hasPoster = item.src.length > 0
  // Without a poster the first frame is the still, so keep the video visible.
  const showVideo = !hasPoster || (active && loaded)

  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (active) void v.play()?.catch(() => undefined)
    else {
      v.pause()
      try {
        v.currentTime = 0
      } catch {}
    }
  }, [active])

  return (
    <>
      <Placeholder />
      {hasPoster ? (
        <img
          className="absolute inset-0 size-full object-cover"
          src={item.src}
          alt={item.alt}
          loading={tier === "full" ? "eager" : "lazy"}
          decoding="async"
          style={{ opacity: showVideo ? 0 : 1 }}
        />
      ) : null}
      <video
        ref={ref}
        className="absolute inset-0 size-full object-cover"
        muted
        loop
        playsInline
        preload={hasPoster ? "none" : "metadata"}
        poster={hasPoster ? item.src : undefined}
        onLoadedData={() => setLoaded(true)}
        style={{ opacity: showVideo ? 1 : 0 }}
      >
        <source src={item.videoSrc} />
      </video>
    </>
  )
}

function GalleryTileComponent({
  item,
  rect,
  top,
  tier,
  reducedMotion,
  onDelete,
  tileActions,
  tileDetail,
  generatingLabel,
  selection,
}: GalleryTileProps) {
  const [hovered, setHovered] = useState(false)
  const style = rectStyle(rect, top)
  const overlay = selection ? (
    <SelectionOverlay item={item} selection={selection} />
  ) : null

  if (item.status === "generating") {
    return (
      <div className="studio-tile" style={style}>
        <GenerationTile
          state="generating"
          className="size-full"
          generatingLabel={generatingLabel?.(item)}
        />
      </div>
    )
  }
  if (item.status === "failed" && tileActions) {
    return (
      <div className="studio-tile" style={style}>
        <GenerationTile
          state="failed"
          failureLabel={item.failureLabel}
          className="size-full"
          actions={tileActions(item)}
        />
        {overlay}
      </div>
    )
  }
  if (item.status === "failed") {
    return (
      <div className="studio-tile group" style={style}>
        <GenerationTile
          state="failed"
          failureLabel={item.failureLabel}
          className="size-full"
        />
        {onDelete ? (
          <button
            type="button"
            aria-label="Remove"
            className="absolute top-2 right-2 z-[2] flex size-8 items-center justify-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100 hover:bg-black/60"
            onClick={() => onDelete(item)}
          >
            <Trash2 className="size-4" />
          </button>
        ) : null}
        {overlay}
      </div>
    )
  }

  const isVideo = item.kind === "video"
  const isAudio = item.kind === "audio"
  const mediaSrc = isVideo
    ? (item.videoSrc ?? item.src)
    : isAudio
      ? (item.audioSrc ?? item.src)
      : item.src
  const media = isAudio ? (
    <AudioMedia item={item} />
  ) : isVideo ? (
    <HoverVideo
      item={item}
      tier={tier}
      playing={hovered}
      reducedMotion={reducedMotion}
    />
  ) : (
    <StillMedia item={item} tier={tier} />
  )

  const detail = tileDetail?.(item)
  const actions: CardAction[] = tileActions?.(item) ?? [
    { id: "download", label: "Download", icon: Download },
    {
      id: "copy",
      label: "Copy prompt",
      icon: Copy,
      onSelect: () => void copyText(item.prompt),
    },
    {
      id: "share",
      label: "Share",
      icon: Share2,
      onSelect: () => {
        const url = new URL(mediaSrc, window.location.href).href
        if (navigator.share)
          void navigator
            .share({ text: item.prompt, url })
            .catch(() => undefined)
        else void copyText(`${item.prompt}\n${url}`)
      },
    },
    ...(onDelete
      ? [
          {
            id: "delete",
            label: "Delete",
            icon: Trash2,
            danger: true,
            onSelect: () => onDelete(item),
          },
        ]
      : []),
  ]

  return (
    <div className="studio-tile" style={style}>
      <GenerationTile
        className="size-full"
        media={media}
        actions={actions}
        generation={{
          src: mediaSrc,
          poster: isVideo ? item.src || undefined : undefined,
          mediaType: item.kind,
          aspectRatio: item.width / item.height,
          prompt: item.prompt,
          model: item.modelLabel,
          createdAt: item.createdAt,
          settings: item.settings,
        }}
        detailRows={detail?.rows}
        detailActions={detail?.actions}
        openLabel={`Open generation: ${item.prompt}`}
        onMouseEnter={isVideo ? () => setHovered(true) : undefined}
        onMouseLeave={isVideo ? () => setHovered(false) : undefined}
        onFocus={isVideo ? () => setHovered(true) : undefined}
        onBlur={isVideo ? () => setHovered(false) : undefined}
      />
      {overlay}
    </div>
  )
}

export const GalleryTile = memo(GalleryTileComponent)
