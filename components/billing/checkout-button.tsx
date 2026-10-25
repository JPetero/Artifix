"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { Loader2 } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import { openBillingPortal, startCheckout } from "@/lib/billing/actions"
import type { CheckoutInput } from "@/lib/billing/checkout"
import { openPaddleCheckout } from "@/lib/billing/paddle-client"
import { cn } from "@/lib/utils"

/**
 * Billing buttons (brief §8, decision 13.39): the Paddle checkout overlay
 * for a plan or a credit pack, and the Paddle customer portal. An active
 * subscriber who picks another plan is switched in place and the page
 * reloads. Signed out, a checkout button opens the
 * sign-up modal and remembers the choice in the URL (`?checkout=…`), so the
 * page continues to checkout after the magic link brings the user back.
 */

export const FOCUS_RING =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

const SIGN_UP_REASON =
  "Create your free account to continue to checkout. We'll send a magic link."

/** `plan:plus:annual` / `pack:small` ⇄ CheckoutInput. */
export function encodeCheckout(input: CheckoutInput): string {
  return input.kind === "subscription"
    ? `plan:${input.plan}:${input.interval}`
    : `pack:${input.pack}`
}

export function decodeCheckout(value: string | null): CheckoutInput | null {
  if (!value) return null
  const [kind, a, b] = value.split(":")
  if (kind === "plan" && (a === "starter" || a === "plus" || a === "ultra"))
    if (b === "monthly" || b === "annual")
      return { kind: "subscription", plan: a, interval: b }
  if (kind === "pack" && (a === "small" || a === "medium" || a === "large"))
    return { kind: "topup", pack: a }
  return null
}

/** Runs checkout / portal actions, opens Paddle or redirects; exposes busy and error states. */
export function useBillingRedirect() {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)

  const checkout = useCallback((input: CheckoutInput) => {
    setError(null)
    startTransition(async () => {
      const result = await startCheckout(input).catch(() => null)
      if (!result) return setError("Could not start checkout. Try again.")
      if (!result.ok) return setError(result.error)
      const target = result.data
      setLeaving(true)
      if (target.kind === "checkout") {
        await openPaddleCheckout(target, () => setLeaving(false)).catch(() => {
          setLeaving(false)
          setError("Could not open checkout. Try again.")
        })
        return
      }
      window.location.assign(target.url)
    })
  }, [])

  const portal = useCallback(() => {
    setError(null)
    startTransition(async () => {
      const result = await openBillingPortal().catch(() => null)
      if (!result) return setError("Could not open billing. Try again.")
      if (!result.ok) return setError(result.error)
      if (result.data.kind === "checkout") return
      setLeaving(true)
      window.location.assign(result.data.url)
    })
  }, [])

  return { checkout, portal, busy: pending || leaving, error, setError }
}

const VARIANT = {
  accent:
    "bg-primary text-primary-foreground shadow-[inset_0_-3px_0_rgba(0,0,0,0.28)] hover:brightness-110",
  light:
    "bg-white text-[#131517] shadow-[inset_0_-3px_0_rgba(0,0,0,0.18)] hover:bg-white/90",
  dark: "border border-white/10 bg-white/5 text-foreground hover:bg-white/10",
} as const

export type CheckoutButtonVariant = keyof typeof VARIANT

export function checkoutButtonClass(
  variant: CheckoutButtonVariant,
  className?: string
): string {
  return cn(
    "inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] px-4 text-sm leading-5 font-semibold transition-[filter,background-color] disabled:cursor-not-allowed disabled:opacity-60",
    VARIANT[variant],
    FOCUS_RING,
    className
  )
}

export function CheckoutButton({
  input,
  children,
  variant = "dark",
  className,
  disabled,
  onError,
}: {
  input: CheckoutInput
  children: React.ReactNode
  variant?: CheckoutButtonVariant
  className?: string
  disabled?: boolean
  onError?: (message: string | null) => void
}) {
  const gate = useAuthGate()
  const { checkout, busy, error } = useBillingRedirect()
  const report = useRef(onError)
  useEffect(() => {
    report.current = onError
  })
  useEffect(() => report.current?.(error), [error])
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={() => {
        if (!gate.signedIn) {
          const url = new URL(window.location.href)
          url.searchParams.set("checkout", encodeCheckout(input))
          window.history.replaceState(null, "", url)
          gate.openSignIn(SIGN_UP_REASON)
          return
        }
        checkout(input)
      }}
      className={checkoutButtonClass(variant, className)}
    >
      {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
      {children}
    </button>
  )
}

export function PortalButton({
  children = "Manage billing",
  variant = "dark",
  className,
}: {
  children?: React.ReactNode
  variant?: CheckoutButtonVariant
  className?: string
}) {
  const { portal, busy, error } = useBillingRedirect()
  return (
    <div className="flex w-full flex-col gap-2">
      <button
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={portal}
        className={checkoutButtonClass(variant, className)}
      >
        {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
        {children}
      </button>
      {error ? (
        <p role="alert" className="text-sm leading-5 text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/**
 * After the magic link brings a new user back with `?checkout=…`, continue
 * to checkout once (the choice is removed from the URL first).
 */
export function useResumeCheckout(onError: (message: string) => void) {
  const gate = useAuthGate()
  const { checkout, busy, error } = useBillingRedirect()
  const started = useRef(false)
  useEffect(() => {
    if (!gate.signedIn || started.current) return
    const url = new URL(window.location.href)
    const input = decodeCheckout(url.searchParams.get("checkout"))
    if (!input) return
    started.current = true
    url.searchParams.delete("checkout")
    window.history.replaceState(null, "", url)
    checkout(input)
  }, [checkout, gate.signedIn])
  useEffect(() => {
    if (error) onError(error)
  }, [error, onError])
  return busy
}
