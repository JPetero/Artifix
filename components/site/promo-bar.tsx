"use client"

import { useState, useSyncExternalStore } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Tag, X } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import {
  browserLocalStorage,
  dismissPromo,
  isPromoDismissed,
  PROMO,
  shouldShowPromo,
  type Promo,
} from "@/lib/site/promo"
import { cn } from "@/lib/utils"

const noop = () => () => {}

/**
 * The optional promo bar above the header (ui-inventory §3.2, decision 6.13).
 * Renders nothing unless `PROMO` in lib/site/promo.ts is set, live, meant
 * for this page and viewer, and not dismissed in this browser. The whole bar
 * is one control (a link, or the sign-up modal); the close button is
 * separate and also shows on mobile.
 */
export function PromoBar({ promo = PROMO }: { promo?: Promo | null }) {
  const pathname = usePathname() ?? "/"
  const gate = useAuthGate()
  // Dismissal lives in localStorage: unknown during SSR, so the bar only
  // appears after hydration (never a flash for people who closed it).
  const visible = useSyncExternalStore(
    noop,
    () =>
      shouldShowPromo(promo, {
        pathname,
        signedIn: gate.signedIn,
        now: Date.now(),
        dismissed: promo
          ? isPromoDismissed(browserLocalStorage(), promo.id)
          : true,
      }),
    () => false
  )
  const [closed, setClosed] = useState(false)
  if (!promo || !visible || closed) return null

  const body = (
    <>
      <Tag aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 text-sm leading-5 font-semibold">
        {promo.message}
      </span>
      {promo.cta ? (
        <span className="hidden h-6 shrink-0 items-center rounded-md bg-white px-2.5 text-xs leading-4 font-semibold text-[#131517] shadow-[0_2px_4px_rgba(0,0,0,0.2)] md:inline-flex">
          {promo.cta}
        </span>
      ) : null}
    </>
  )
  const bodyClass =
    "flex min-h-11 w-full items-center gap-2 py-2 pr-12 pl-4 text-left outline-none focus-visible:underline md:justify-center md:pl-12"

  return (
    <div
      data-promo-bar=""
      className="relative z-[21] flex-none animate-in border-b border-white/20 bg-primary text-[#131517] shadow-[0_0_12px_rgba(29,172,214,0.5)] duration-300 fade-in-0 slide-in-from-top-1"
    >
      {promo.href ? (
        <Link href={promo.href} className={bodyClass}>
          {body}
        </Link>
      ) : (
        <button
          type="button"
          className={bodyClass}
          onClick={() =>
            gate.openSignIn("Create your account with a magic link.")
          }
        >
          {body}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss promotion"
        title="Dismiss promotion"
        onClick={() => {
          dismissPromo(browserLocalStorage(), promo.id)
          setClosed(true)
        }}
        className={cn(
          "absolute top-1/2 right-3 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg outline-none hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-[#131517]"
        )}
      >
        <X aria-hidden className="size-5" strokeWidth={1.5} />
      </button>
    </div>
  )
}
