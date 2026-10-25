"use client"

import { useEffect, useId, useMemo, useState } from "react"
import { Loader2, Sparkles } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import { UpgradeModal } from "@/components/billing/upgrade-modal"
import { Button } from "@/components/ui/button"
import { getModel } from "@/generation/catalog"
import { BILLING_ERROR_CODES } from "@/lib/billing/errors"
import {
  refreshPricingRules,
  useGenerationPrice,
} from "@/lib/billing/use-pricing"
import type { StudioBuild } from "@/lib/studios/plane"
import { cn } from "@/lib/utils"

import type { StudioRunner } from "./use-studio-runner"

const NO_SETTINGS: Readonly<Record<string, unknown>> = {}

/** "✦ 12" for `count` runs of one price, or the hook's own label. */
function totalLabel(
  price: ReturnType<typeof useGenerationPrice>,
  count: number
): string {
  if (price.status !== "ready" || price.waived || count <= 1) return price.label
  const total = (price.credits ?? 0) * count
  return `✦ ${price.estimated ? "from " : ""}${total.toLocaleString("en-US")}`
}

/**
 * A studio's Generate button (decision 13.32): the price comes from the
 * billing hooks for the build's first plane (every run of a build shares its
 * settings, so a multi-run build costs that times the run count), signed-out
 * presses open the sign-in modal, and a refused run says why on the error
 * line (too few credits also opens the upgrade modal).
 */
export function GenerateBar({
  runner,
  build,
  label = "Generate",
  note,
  className,
}: {
  runner: StudioRunner
  build: StudioBuild
  label?: string
  /** One line under the button (what the run makes, how long it takes). */
  note?: string
  className?: string
}) {
  const gate = useAuthGate()
  const id = useId()
  const mine = runner.source === id
  const first = build.runs[0]
  const modelId = first?.plane.model
  const entry = useMemo(() => (modelId ? getModel(modelId) : null), [modelId])
  const price = useGenerationPrice(
    entry,
    first?.plane.settings ?? NO_SETTINGS,
    first?.plane.media,
    {
      ...(first?.plane.inputMode ? { inputMode: first.plane.inputMode } : {}),
      isAdmin: runner.isAdmin,
    }
  )
  const count = build.runs.length
  const failure = mine ? runner.runs.lastError : null
  const [upgradeClosed, setUpgradeClosed] = useState<object | null>(null)
  const insufficient =
    failure?.code === BILLING_ERROR_CODES.INSUFFICIENT_CREDITS
  useEffect(() => {
    if (failure?.code === BILLING_ERROR_CODES.PRICE_CHANGED)
      void refreshPricingRules()
  }, [failure])

  // One batch at a time per page; the sending button says so.
  const busy = runner.progress !== null || runner.runs.submitting
  const sending = busy && mine
  const unpriced =
    build.error === null && price.status === "unavailable"
      ? "This combination has no price yet. Try other settings."
      : null
  const reason = build.error ?? unpriced
  const disabled = busy || reason !== null || price.status === "loading"
  // The exact price only: never a "from" price, and none for admins.
  const expected =
    price.status === "ready" && !price.waived && !price.estimated
      ? (price.credits ?? undefined)
      : undefined
  // No price until the form builds a run (the reason line says what is missing).
  const cost = count ? totalLabel(price, count) : ""

  const press = () =>
    gate.requireAuth(() => void runner.submitAll(build.runs, expected, id))

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Button
        size="lg"
        className="h-12 w-full rounded-xl text-base font-semibold"
        disabled={disabled}
        onClick={press}
      >
        {sending ? (
          <Loader2 aria-hidden className="animate-spin" />
        ) : (
          <Sparkles aria-hidden />
        )}
        {sending && runner.progress
          ? runner.progress.total > 1
            ? `Sending ${runner.progress.sent + 1} of ${runner.progress.total}`
            : "Sending"
          : label}
        {!sending && cost ? (
          <span className="ml-1 font-medium tabular-nums opacity-80">
            {cost}
          </span>
        ) : null}
      </Button>
      {reason ? (
        <p className="text-xs leading-4 text-muted-foreground">{reason}</p>
      ) : note ? (
        <p className="text-xs leading-4 text-muted-foreground">{note}</p>
      ) : null}
      {mine && runner.runs.error ? (
        <p role="alert" className="text-xs leading-4 text-destructive">
          {runner.runs.error}
        </p>
      ) : null}
      <UpgradeModal
        open={insufficient && upgradeClosed !== failure}
        onOpenChange={(open) => {
          if (!open) setUpgradeClosed(failure)
        }}
        needed={failure?.details?.needed}
        cost={failure?.details?.cost}
      />
    </div>
  )
}
