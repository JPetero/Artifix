"use client"

import { useEffect } from "react"
import { CheckCircle2, Info } from "lucide-react"

/**
 * The note after the Paddle checkout redirects back (`?checkout=success`),
 * or after a plan switch (`?plan=changed`, shown as a success).
 * The webhook grants credits, usually within seconds; after a success the
 * page reloads once so the new balance shows. The query is removed from the
 * address bar first, so the reload shows the plain page.
 */
export function CheckoutNotice({ kind }: { kind: "success" | "canceled" }) {
  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.delete("checkout")
    url.searchParams.delete("plan")
    window.history.replaceState(null, "", url)
    if (kind !== "success") return
    const timer = window.setTimeout(() => window.location.reload(), 4000)
    return () => window.clearTimeout(timer)
  }, [kind])
  const success = kind === "success"
  return (
    <p
      role="status"
      className={
        success
          ? "flex items-start gap-2 rounded-xl border border-[#5fd39a]/40 bg-[#5fd39a]/10 px-4 py-3 text-sm leading-5"
          : "flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-5"
      }
    >
      {success ? (
        <CheckCircle2
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-[#5fd39a]"
        />
      ) : (
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
      )}
      {success
        ? "Payment received. Your credits are being added and will show here in a few seconds."
        : "Checkout was canceled. Nothing was charged."}
    </p>
  )
}
