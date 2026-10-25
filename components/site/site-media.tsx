/* eslint-disable @next/next/no-img-element -- showcase media lives in our storage; no image proxy. */
"use client"

import { createContext, useContext, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"

import type { SiteMediaEntry, SiteMediaMap } from "@/lib/site/media-keys"
import { cn } from "@/lib/utils"

/**
 * Showcase media in the browser (decision 13.34). The root layout reads the
 * `site_media` map and provides it here; `SiteMediaFill` renders a slot's
 * media when one exists and its SVG art (`children`) otherwise.
 */

const SiteMediaContext = createContext<SiteMediaMap>({})

export function SiteMediaProvider({
  media,
  children,
}: {
  media: SiteMediaMap
  children: ReactNode
}) {
  return (
    <SiteMediaContext.Provider value={media}>
      {children}
    </SiteMediaContext.Provider>
  )
}

/** The slot's entry, or undefined while it has none. */
export function useSiteMedia(
  key: string | undefined
): SiteMediaEntry | undefined {
  const media = useContext(SiteMediaContext)
  return key ? media[key] : undefined
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduced(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  return reduced
}

/**
 * Fills its (positioned, fixed-aspect) parent with a slot's media: a muted
 * looping video that plays only while on screen and never under reduced
 * motion, or a lazy image. Without media it renders `children`, the art.
 * `entry` (from a server read) wins over the provider's `mediaKey` lookup.
 */
export function SiteMediaFill({
  mediaKey,
  entry: given,
  decorative = true,
  eager = false,
  className,
  children,
}: {
  mediaKey?: string
  entry?: SiteMediaEntry
  /** Hide from assistive tech when nearby text already says what it shows. */
  decorative?: boolean
  eager?: boolean
  className?: string
  children?: ReactNode
}) {
  const fromContext = useSiteMedia(mediaKey)
  const entry = given ?? fromContext
  const video = useRef<HTMLVideoElement>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const node = video.current
    if (!node || entry?.kind !== "video") return
    if (reduced) {
      node.pause()
      return
    }
    const observer = new IntersectionObserver(([item]) => {
      if (item?.isIntersecting) void node.play()?.catch(() => undefined)
      else node.pause()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [entry?.kind, entry?.url, reduced])

  if (!entry) return <>{children}</>
  const box = cn("absolute inset-0 size-full object-cover", className)
  const label = decorative ? undefined : entry.alt || undefined
  return entry.kind === "video" ? (
    <video
      ref={video}
      className={box}
      src={entry.url}
      muted
      loop
      playsInline
      preload="metadata"
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  ) : (
    <img
      src={entry.url}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={box}
    />
  )
}
