/* eslint-disable @next/next/no-img-element -- covers are our own SVG art or files in our storage; no image proxy. */
"use client"

import { useEffect, useRef } from "react"

import { useSiteMedia } from "@/components/site/site-media"
import type { PresetCoverKind } from "@/lib/presets/types"
import { siteMediaKey } from "@/lib/site/media-keys"
import { cn } from "@/lib/utils"

import styles from "./effect-cover.module.css"
import { useMediaVisibility, usePrefersReducedMotion } from "./hooks"

/**
 * One effect's cover, filling its (fixed aspect) parent:
 * - a looping muted video, mounted once the tile nears the viewport and
 *   kept mounted after that, playing only while visible;
 * - an image, lazy-loaded;
 * - our own art (`/effect-covers/<category>.svg`) with a slow drift and
 *   light sweep, tinted per effect so a category's tiles differ. While a
 *   preset still has this art, its showcase media (`effect.<slug>`,
 *   decision 13.34) is shown instead when it exists.
 * Reduced motion shows the still frame or still art.
 */
export function EffectCover({
  coverUrl: ownUrl,
  coverKind: ownKind,
  seed,
  label,
  eager = false,
  className,
}: {
  coverUrl: string
  coverKind: PresetCoverKind
  /** The effect's slug: its showcase slot, and the art's tint. */
  seed: string
  /** Alt text; empty when a visible title already names the effect. */
  label: string
  /** Load at once (above the fold). */
  eager?: boolean
  className?: string
}) {
  const showcase = useSiteMedia(
    ownKind === "placeholder" ? siteMediaKey.effect(seed) : undefined
  )
  const coverUrl = showcase?.url ?? ownUrl
  const coverKind: PresetCoverKind = showcase?.kind ?? ownKind
  const box = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const reduced = usePrefersReducedMotion()
  const { near, visible } = useMediaVisibility(box)
  const play = visible && !reduced

  useEffect(() => {
    const node = video.current
    if (!node) return
    if (play) void node.play()?.catch(() => undefined)
    else node.pause()
  }, [play, near])

  return (
    <div
      ref={box}
      className={cn(
        "absolute inset-0 overflow-hidden bg-(--surface-bg)",
        coverKind === "placeholder" && !play && styles.still,
        className
      )}
    >
      {coverKind === "video" ? (
        near || eager ? (
          <video
            ref={video}
            className="absolute inset-0 size-full object-cover"
            src={coverUrl}
            muted
            loop
            playsInline
            preload="metadata"
            aria-label={label || undefined}
            aria-hidden={label ? undefined : true}
          />
        ) : null
      ) : coverKind === "image" ? (
        <img
          src={coverUrl}
          alt={label}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <>
          <img
            src={coverUrl}
            alt={label}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className={cn(
              "absolute inset-0 size-full object-cover",
              styles.art
            )}
            style={{ filter: `hue-rotate(${tint(seed)}deg) saturate(1.05)` }}
          />
          <span
            aria-hidden
            className={cn("pointer-events-none absolute inset-0", styles.sheen)}
          />
        </>
      )}
    </div>
  )
}

/** A stable tint between -28 and +28 degrees from the slug. */
function tint(seed: string): number {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return (Math.abs(hash) % 57) - 28
}
