/* eslint-disable @next/next/no-img-element */
"use client"

import { useEffect, useState } from "react"

import { SiteMediaFill } from "@/components/site/site-media"
import { BRAND_NAME } from "@/lib/brand"
import { siteMediaKey, type AuthSlide } from "@/lib/site/media-keys"
import { cn } from "@/lib/utils"

/**
 * The auth modal's left pane at xl (ui-inventory §4.8): an autoplaying story
 * carousel with progress bars that double as slide buttons. Reduced motion
 * stops autoplay; picking a slide stops it too. Each slide shows its
 * showcase media (`auth.<slide>`, made with the app by `pnpm
 * media:showcase`, decision 13.34) and our drawn art until then.
 */

const SLIDES: readonly {
  slot: AuthSlide
  label: string
  chip: string
  title: string
  caption: string
  src: string
}[] = [
  {
    slot: "video",
    label: "Video",
    chip: "Text & image to video",
    title: "Make videos",
    caption: "Describe a scene or start from a frame.",
    src: "/showcase/auth-video.svg",
  },
  {
    slot: "image",
    label: "Image",
    chip: "Many image models",
    title: "Create images",
    caption: "From a prompt or your own references.",
    src: "/showcase/auth-image.svg",
  },
  {
    slot: "library",
    label: "Library",
    chip: "Projects",
    title: "Keep it all",
    caption: "Every generation stays in your library.",
    src: "/showcase/auth-library.svg",
  },
]

const SLIDE_MS = 5000

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function AuthShowcase({ className }: { className?: string }) {
  const [index, setIndex] = useState(0)
  const [autoplay, setAutoplay] = useState(true)

  useEffect(() => {
    if (!autoplay || prefersReducedMotion()) return
    const timer = window.setTimeout(
      () => setIndex((current) => (current + 1) % SLIDES.length),
      SLIDE_MS
    )
    return () => window.clearTimeout(timer)
  }, [autoplay, index])

  const slide = SLIDES[index]!
  return (
    <aside
      aria-label={`About ${BRAND_NAME}`}
      className={cn(
        "relative h-full overflow-hidden rounded-xl bg-black",
        className
      )}
    >
      {SLIDES.map((item, n) => (
        <div
          key={item.slot}
          aria-hidden
          className={cn(
            "absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none",
            n === index ? "opacity-100" : "opacity-0"
          )}
        >
          <SiteMediaFill mediaKey={siteMediaKey.auth(item.slot)}>
            <img
              src={item.src}
              alt=""
              className="absolute inset-0 size-full object-cover"
            />
          </SiteMediaFill>
        </div>
      ))}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-b from-transparent via-black/20 to-black/80"
      />
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5">
        <span className="w-fit rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold backdrop-blur">
          {slide.chip}
        </span>
        <p
          className="font-heading text-[40px] leading-[48px] font-bold tracking-[-0.8px] uppercase"
          // Announce a slide only when the user picked it, not every 5 s.
          aria-live={autoplay ? "off" : "polite"}
        >
          {slide.title}
        </p>
        <p className="text-sm text-white/50">{slide.caption}</p>
        <div className="mt-3 grid grid-cols-3 gap-1">
          {SLIDES.map((item, n) => (
            <button
              key={item.label}
              type="button"
              aria-label={`Show ${item.label}`}
              aria-current={n === index ? "true" : undefined}
              className="group flex flex-col gap-2 text-left focus-visible:outline-none"
              onClick={() => {
                setIndex(n)
                setAutoplay(false)
              }}
            >
              <span className="h-1 overflow-hidden rounded-full bg-white/20 group-focus-visible:ring-2 group-focus-visible:ring-ring">
                <span
                  key={n === index ? `active-${index}` : "idle"}
                  className={cn(
                    "block h-full rounded-full bg-white",
                    n < index && "w-full",
                    n > index && "w-0",
                    n === index &&
                      (autoplay
                        ? "w-full origin-left animate-[auth-story_5s_linear_both] motion-reduce:animate-none"
                        : "w-full")
                  )}
                />
              </span>
              <span
                className={cn(
                  "text-xs",
                  n === index ? "font-medium text-white" : "text-white/40"
                )}
              >
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </div>
      <style>{`@keyframes auth-story { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
    </aside>
  )
}
