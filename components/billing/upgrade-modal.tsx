"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Sparkle } from "lucide-react"

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { getUpgradeOptions, type UpgradeOptions } from "@/lib/billing/actions"
import { cn } from "@/lib/utils"

import { FOCUS_RING } from "./checkout-button"
import { TopupPackGrid } from "./topup-packs"

/**
 * The upgrade modal (brief §7 Submit step 2, §9 Generate button): opened by
 * the generator when a submit answers INSUFFICIENT_CREDITS. It shows the
 * shortfall, the credit packs for the user's plan (the Paddle checkout) and a
 * link to the plans on /pricing.
 *
 *   <UpgradeModal open={open} onOpenChange={setOpen} needed={details.needed} />
 *
 * `needed` is `details.needed` of the failed submit (cost − balance); with
 * `cost` and `balance` it can say both numbers.
 */

const NUMBER = new Intl.NumberFormat("en-US")

export type UpgradeModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Credits missing for the run the user tried (cost − balance). */
  needed?: number
  /** The run's cost, when known. */
  cost?: number
}

export function UpgradeModal({
  open,
  onOpenChange,
  needed,
  cost,
}: UpgradeModalProps) {
  const [options, setOptions] = useState<UpgradeOptions | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let live = true
    getUpgradeOptions()
      .then((result) => {
        if (!live) return
        setError(result.ok ? null : result.error)
        if (result.ok) setOptions(result.data)
      })
      .catch(() => {
        if (live) setError("Could not load your balance. Try again.")
      })
    return () => {
      live = false
    }
  }, [open])

  const shortfall =
    needed ??
    (cost !== undefined && options
      ? Math.max(0, cost - options.balance)
      : undefined)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Get more credits</DialogTitle>
          <DialogDescription>
            {shortfall !== undefined && shortfall > 0
              ? `This generation needs ${NUMBER.format(shortfall)} more credit${shortfall === 1 ? "" : "s"}${cost !== undefined ? ` (it costs ${NUMBER.format(cost)})` : ""}.`
              : "You don't have enough credits for this generation."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            {options ? (
              <p className="flex items-center gap-1.5 text-sm leading-5 text-q-text-secondary">
                <Sparkle
                  aria-hidden
                  className="size-4 fill-current text-primary"
                />
                Your balance: {NUMBER.format(options.balance)} credits
              </p>
            ) : null}
            <div className="flex flex-col gap-2">
              <h3 className="text-sm leading-5 font-semibold">Credit packs</h3>
              <p className="text-[13px] leading-5 text-muted-foreground">
                One-time purchases. Pack credits never expire.
              </p>
              <TopupPackGrid
                plan={options?.plan ?? "free"}
                offers={options?.packs ?? null}
                compact
              />
            </div>
            <div className="flex flex-col items-start gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm leading-5">
                Plans add credits every month and run more generations at once.
              </p>
              <Link
                href="/pricing"
                onClick={() => onOpenChange(false)}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-white/5 px-3 text-sm font-semibold hover:bg-white/10",
                  FOCUS_RING
                )}
              >
                See plans
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </div>
            {error ? (
              <p role="alert" className="text-sm leading-5 text-[#ff8a8a]">
                {error}
              </p>
            ) : null}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
