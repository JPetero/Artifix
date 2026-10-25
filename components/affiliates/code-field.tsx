"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { BadgePercent, Loader2, X } from "lucide-react"

import { PILL } from "@/components/admin/admin-ui"
import { Input } from "@/components/ui/input"
import {
  applyAffiliateCode,
  removeAffiliateCode,
} from "@/lib/affiliates/actions"
import type { CodeBarState } from "@/lib/affiliates/reads"

/**
 * "Have a code?" (decision 13.30) on /pricing and /account/billing. Applying
 * checks the code on the server and keeps it in a cookie for checkout. A
 * `?ref=CODE` link applies it once on arrival and is removed from the URL.
 */

const DATE = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
})

export function AffiliateCodeField({ state }: { state: CodeBarState }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [value, setValue] = useState("")
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(state.problem)
  const fromLink = useRef(false)

  const apply = (code: string) =>
    start(async () => {
      setError(null)
      const result = await applyAffiliateCode({ code }).catch(() => null)
      if (!result) return setError("Could not apply the code. Try again.")
      if (!result.ok) return setError(result.error)
      setValue("")
      setOpen(false)
      if (fromLink.current) {
        // Drop ?ref= so a reload or a shared URL does not apply it again.
        const url = new URL(window.location.href)
        url.searchParams.delete("ref")
        router.replace(`${url.pathname}${url.search}${url.hash}`, {
          scroll: false,
        })
        return
      }
      router.refresh()
    })

  useEffect(() => {
    if (fromLink.current) return
    const ref = new URL(window.location.href).searchParams.get("ref")
    if (!ref) return
    fromLink.current = true
    if (!state.referral) apply(ref)
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (state.referral)
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-sm leading-5 text-q-text-secondary"
      >
        <BadgePercent aria-hidden className="size-4 shrink-0 text-primary" />
        {state.referral.open
          ? `Referral discount (${state.referral.code}): ${state.referral.discountPercent}% off every payment until ${DATE.format(new Date(state.referral.windowEndsAt))}.`
          : `Your referral discount (${state.referral.code}) ended on ${DATE.format(new Date(state.referral.windowEndsAt))}.`}
      </p>
    )

  if (state.applied)
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm leading-5">
        <BadgePercent aria-hidden className="size-4 shrink-0 text-primary" />
        <span>
          Code <strong>{state.applied.code}</strong> applied:{" "}
          {state.applied.discountPercent}% off your payments for{" "}
          {state.applied.windowMonths} months, at checkout.
        </span>
        <button
          type="button"
          className={PILL}
          disabled={pending}
          onClick={() =>
            start(async () => {
              await removeAffiliateCode().catch(() => null)
              router.refresh()
            })
          }
        >
          <X aria-hidden className="size-4" />
          Remove
        </button>
      </div>
    )

  return (
    <div className="flex flex-col gap-2">
      {open ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (value.trim()) apply(value)
          }}
        >
          <label htmlFor="affiliate-code" className="sr-only">
            Affiliate code
          </label>
          <Input
            id="affiliate-code"
            className="w-[220px]"
            value={value}
            maxLength={24}
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="CODE"
            invalid={Boolean(error)}
            onChange={(event) => setValue(event.target.value)}
          />
          <button
            type="submit"
            className={PILL}
            disabled={pending || !value.trim()}
          >
            {pending ? (
              <Loader2 aria-hidden className="size-4 animate-spin" />
            ) : null}
            Apply
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="self-start text-sm leading-5 text-q-text-secondary underline-offset-4 hover:text-foreground hover:underline"
          onClick={() => setOpen(true)}
        >
          Have a code?
        </button>
      )}
      {error ? (
        <p role="alert" className="text-sm leading-5 text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
