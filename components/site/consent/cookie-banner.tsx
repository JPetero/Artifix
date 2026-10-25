"use client"

import { useEffect, useId, useRef } from "react"
import Link from "next/link"
import { SlidersHorizontal } from "lucide-react"

import { BRAND_NAME } from "@/lib/brand"
import { cn } from "@/lib/utils"

/** Equal-weight choice buttons (decision 6.13: Reject is never the weaker one). */
export const CONSENT_BUTTON =
  "inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] px-3 text-sm leading-5 font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--surface-bg)"
export const CONSENT_CHOICE = cn(
  CONSENT_BUTTON,
  "bg-white/10 text-foreground hover:bg-white/15"
)
export const CONSENT_OUTLINE = cn(
  CONSENT_BUTTON,
  "border border-white/10 text-foreground hover:bg-white/5"
)

/**
 * The cookie card (ui-inventory §3.5, decision 6.13): bottom-right at ≥768,
 * a compact bottom card below. While it shows, its height is published as
 * `--consent-inset` so layouts can reserve the space on mobile and the card
 * never covers a page's primary CTA. It never takes focus.
 */
export function CookieBanner({
  onAcceptAll,
  onReject,
  onPreferences,
}: {
  onAcceptAll: () => void
  onReject: () => void
  onPreferences: () => void
}) {
  const titleId = useId()
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    const root = document.documentElement
    const update = () =>
      root.style.setProperty(
        "--consent-inset",
        `${Math.ceil(node.getBoundingClientRect().height) + 24}px`
      )
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => {
      observer.disconnect()
      root.style.setProperty("--consent-inset", "0px")
    }
  }, [])

  return (
    <section
      ref={ref}
      role="region"
      aria-labelledby={titleId}
      data-cookie-banner=""
      className="fixed inset-x-3 bottom-3 z-[25] flex animate-in flex-col gap-2.5 rounded-2xl border border-(--hairline) bg-(--surface-bg) p-3 shadow-[0_20px_25px_-5px_rgba(0,0,0,0.3),0_8px_10px_-6px_rgba(0,0,0,0.3)] duration-300 fade-in-0 slide-in-from-bottom-2 md:inset-x-auto md:right-4 md:bottom-4 md:w-[400px] md:gap-4 md:p-4"
    >
      <div className="flex flex-col gap-1 md:gap-1.5">
        <h2
          id={titleId}
          className="text-base leading-6 font-semibold md:text-[18px]"
        >
          Cookies on {BRAND_NAME}
        </h2>
        <p className="text-xs leading-4 font-normal text-q-text-secondary md:text-sm md:leading-5">
          We use necessary cookies to keep you signed in. Analytics and
          marketing cookies stay off unless you allow them. Read the{" "}
          <Link
            href="/legal/privacy"
            className="text-foreground underline underline-offset-2"
          >
            Privacy Policy
          </Link>
          .
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-1 max-md:[&>button]:h-9 max-md:[&>button]:text-[13px]">
        <button type="button" className={CONSENT_CHOICE} onClick={onReject}>
          Reject non-essential
        </button>
        <button type="button" className={CONSENT_CHOICE} onClick={onAcceptAll}>
          Accept all
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          className={cn(CONSENT_OUTLINE, "col-span-2 md:col-span-1")}
          onClick={onPreferences}
        >
          <SlidersHorizontal aria-hidden className="size-4" />
          Preferences
        </button>
      </div>
    </section>
  )
}
