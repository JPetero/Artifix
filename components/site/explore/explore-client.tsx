"use client"

import { useRef } from "react"
import { ArrowRight, Check } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import { cn } from "@/lib/utils"

import { SIGN_UP_REASON } from "../header-actions"
import { SignUpArt } from "./art"

/**
 * The Explore sign-up block (ui-inventory §4.1.2): signed-out visitors only,
 * one button that opens the sign-up modal. The CTA is the white 3D button:
 * the page's cerulean CTA is the hero's.
 */
export function SignUpBlock({
  modelCount,
  className,
}: {
  modelCount: number
  className?: string
}) {
  const gate = useAuthGate()
  if (gate.signedIn) return null
  return (
    <button
      type="button"
      onClick={() => gate.openSignIn(SIGN_UP_REASON)}
      className={cn(
        "group relative flex aspect-[351/197] w-full flex-col justify-between overflow-hidden rounded-lg bg-(--surface-bg) p-3 text-left ring-1 ring-white/20 transition-opacity outline-none ring-inset hover:opacity-95 focus-visible:ring-2 focus-visible:ring-ring sm:p-6 lg:aspect-auto lg:min-h-66 lg:rounded-[20px] lg:p-[22px]",
        className
      )}
    >
      <SignUpArt />
      <span
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(90deg,rgba(0,0,0,0.85)_0%,rgba(0,0,0,0.7)_38%,rgba(0,0,0,0.25)_70%,rgba(0,0,0,0.15)_100%)]"
      />
      <span className="relative flex flex-col gap-3">
        <span className="font-heading text-[22px] leading-[26px] font-bold tracking-[-0.04em] uppercase sm:text-[36px] sm:leading-10">
          <span className="block bg-gradient-to-b from-white to-[#999] bg-clip-text text-transparent">
            Start creating
          </span>
          <span className="block text-foreground">with one email</span>
        </span>
        <span className="flex flex-col gap-1 text-xs leading-4 font-normal text-white/70">
          <span className="flex items-center gap-1.5">
            <Check aria-hidden className="size-4" /> No password: we email you a
            sign-in link
          </span>
          <span className="flex items-center gap-1.5">
            <Check aria-hidden className="size-4" /> {modelCount} image and
            video models in one place
          </span>
          <span className="flex items-center gap-1.5 max-[430px]:hidden">
            <Check aria-hidden className="size-4" /> Everything you make, saved
            to your library
          </span>
        </span>
      </span>
      <span className="relative inline-flex h-10 w-full items-center justify-center gap-2 self-start rounded-[10px] bg-white px-5 text-base leading-6 font-semibold text-[#1B1B1B] shadow-[inset_0_-3px_0_rgba(0,0,0,0.32),0_9px_22px_rgba(0,0,0,0.15)] min-[430px]:w-auto min-[430px]:min-w-[258px] lg:h-12">
        Sign up with email
        <ArrowRight aria-hidden className="size-4" />
      </span>
    </button>
  )
}

/**
 * A looping clip that plays only while hovered (desktop), never under
 * reduced motion; touch and keyboard show the first frame.
 */
export function HoverVideo({
  src,
  label,
  className,
}: {
  src: string
  label: string
  className?: string
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const play = () => {
    const video = ref.current
    if (!video) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    void video.play().catch(() => undefined)
  }
  const stop = () => {
    const video = ref.current
    if (!video) return
    video.pause()
  }
  return (
    <video
      ref={ref}
      src={src}
      aria-label={label}
      muted
      loop
      playsInline
      preload="metadata"
      onPointerEnter={play}
      onPointerLeave={stop}
      className={cn("block size-full object-cover", className)}
    />
  )
}
