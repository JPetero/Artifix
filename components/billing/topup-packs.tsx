"use client"

import { useState } from "react"
import { Sparkle } from "lucide-react"

import {
  PLAN_ORDER,
  PLANS,
  TOPUP_PACK_IDS,
  TOPUP_PACKS,
  formatUsd,
  planFor,
  topupCredits,
  type PlanId,
  type TopupPackId,
} from "@/lib/billing/plans"
import { cn } from "@/lib/utils"

import { CheckoutButton } from "./checkout-button"

/**
 * Credit packs (brief §8, decision 13.14): one-time Paddle payments whose
 * credits never expire. Higher plans get more credits per dollar; the
 * cards show what the viewer's own plan gets, and the rate table shows
 * every plan's "$1 = N credits".
 */

const NUMBER = new Intl.NumberFormat("en-US")

export function TopupPackGrid({
  plan,
  offers,
  compact = false,
}: {
  /** The viewer's plan (rates); Free when signed out. */
  plan: PlanId
  /** Which packs checkout can sell on this deployment (null: none yet). */
  offers: Record<TopupPackId, boolean> | null
  /** Tighter cards for the upgrade modal. */
  compact?: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TOPUP_PACK_IDS.map((id) => {
          const pack = TOPUP_PACKS[id]
          const credits = topupCredits(id, plan)
          const offered = offers?.[id] ?? false
          return (
            <li
              key={id}
              className={cn(
                "flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03]",
                compact ? "p-3" : "p-4"
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm leading-5 font-semibold">{pack.name}</p>
                <p className="text-lg leading-6 font-bold">
                  {formatUsd(pack.priceUsd)}
                </p>
              </div>
              <p className="flex items-center gap-1.5 text-[15px] leading-5 font-semibold">
                <Sparkle
                  aria-hidden
                  className="size-4 fill-current text-primary"
                />
                {NUMBER.format(credits)} credits
              </p>
              <CheckoutButton
                input={{ kind: "topup", pack: id }}
                variant="dark"
                className={compact ? "h-10" : undefined}
                disabled={!offered}
                onError={setError}
              >
                {offered
                  ? `Buy ${NUMBER.format(credits)} credits`
                  : "Coming soon"}
              </CheckoutButton>
            </li>
          )
        })}
      </ul>
      {error ? (
        <p role="alert" className="text-sm leading-5 text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function TopupSection({
  plan,
  offers,
}: {
  plan: PlanId
  offers: Record<TopupPackId, boolean> | null
}) {
  const current = planFor(plan).id
  return (
    <section aria-labelledby="packs-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id="packs-title"
          className="font-heading text-[22px] leading-7 font-bold tracking-[-0.02em] uppercase md:text-[28px] md:leading-8"
        >
          Credit packs
        </h2>
        <p className="text-sm leading-5 text-muted-foreground">
          Need more? Packs are one-time purchases, their credits never expire,
          and higher plans get more credits for every dollar.
        </p>
      </div>
      <TopupPackGrid plan={current} offers={offers} />
      <div
        role="table"
        aria-label="Credits per dollar by plan"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {PLAN_ORDER.map((id) => (
          <div
            key={id}
            role="row"
            className={cn(
              "flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm leading-5",
              id === current
                ? "border-primary/60 bg-primary/10"
                : "border-white/[0.08] bg-white/[0.02]"
            )}
          >
            <span role="rowheader" className="font-medium">
              {PLANS[id].name}
              {id === current ? (
                <span className="sr-only"> (your plan)</span>
              ) : null}
            </span>
            <span role="cell" className="text-q-text-secondary tabular-nums">
              $1 = {PLANS[id].topupCreditsPerUsd}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
