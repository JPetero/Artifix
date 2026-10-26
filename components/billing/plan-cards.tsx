"use client"

import { useCallback, useState } from "react"
import Link from "next/link"
import { Check, Sparkle } from "lucide-react"

import {
  ANNUAL_DISCOUNT,
  PLAN_ORDER,
  PLANS,
  annualPerMonth,
  annualSavings,
  formatUsd,
  type BillingInterval,
  type PlanId,
} from "@/lib/billing/plans"
import { cn } from "@/lib/utils"

import { useAuthGate } from "@/components/auth/auth-gate"

import {
  CheckoutButton,
  FOCUS_RING,
  checkoutButtonClass,
  useResumeCheckout,
} from "./checkout-button"

/**
 * The pricing page's plan section (ui-inventory §4.7, decision 13.14): the
 * Monthly / Annual switch (annual by default, "20% OFF"), and one card per
 * plan with its badges, monthly credits, what typical runs cost, the price,
 * the CTA (the accent colour only on the recommended plan) and its features.
 */

export type PlanCardsViewer = {
  signedIn: boolean
  plan: PlanId
  interval: BillingInterval | null
  /** The subscription is live (active, trialing, past due). */
  subscribed: boolean
}

export type CostExample = { id: string; label: string; credits: number }

const NUMBER = new Intl.NumberFormat("en-US")
const PERCENT = `${Math.round(ANNUAL_DISCOUNT * 100)}% OFF`

const CARD_TINT: Record<PlanId, string> = {
  free: "from-white/[0.04] to-white/[0.01]",
  starter: "from-[#1c2a33] to-[#121a20]",
  plus: "from-[#0d3a4a] to-[#0d1f28]",
  ultra: "from-[#2a1d4a] to-[#141026]",
}

function IntervalToggle({
  interval,
  onChange,
}: {
  interval: BillingInterval
  onChange: (next: BillingInterval) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Billing period"
      className="inline-flex h-10 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1"
    >
      {(["monthly", "annual"] as const).map((value) => {
        const active = interval === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(value)}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-lg px-3 text-sm leading-5 font-medium transition-colors",
              active
                ? "bg-white/10 text-foreground"
                : "text-muted-foreground hover:text-foreground",
              FOCUS_RING
            )}
          >
            {value === "monthly" ? "Monthly" : "Annual"}
            {value === "annual" ? (
              <span className="rounded-md bg-[#E0004E] px-1.5 py-0.5 text-[11px] leading-4 font-bold text-white italic">
                {PERCENT}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function Badge({
  children,
  tone,
}: {
  children: string
  tone: "pink" | "accent"
}) {
  return (
    <span
      className={cn(
        "rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-bold uppercase italic",
        tone === "pink"
          ? "bg-[#E0004E] text-white"
          : "bg-primary text-primary-foreground"
      )}
    >
      {children}
    </span>
  )
}

function equivalents(credits: number, examples: CostExample[]): string[] {
  return examples
    .filter((example) => example.credits > 0)
    .slice(0, 2)
    .map(
      (example) =>
        `≈ ${NUMBER.format(Math.floor(credits / example.credits))} ${example.label}`
    )
}

export function PlanCards({
  viewer,
  examples,
  offers,
  signupBonus,
}: {
  viewer: PlanCardsViewer
  examples: CostExample[]
  /** SIGNUP_BONUS_CREDITS: the Free card only promises a bonus when there is one. */
  signupBonus: number
  /** Which plan/interval checkouts are configured on this deployment. */
  offers: Record<
    Exclude<PlanId, "free">,
    Record<BillingInterval, boolean>
  > | null
}) {
  const [interval, setBilling] = useState<BillingInterval>("annual")
  const [errors, setErrors] = useState<Partial<Record<PlanId, string>>>({})
  const gate = useAuthGate()
  const [resumeError, setResumeError] = useState<string | null>(null)
  const resuming = useResumeCheckout(
    useCallback((m: string) => setResumeError(m), [])
  )

  return (
    <section aria-labelledby="plans-title" className="flex flex-col gap-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h2
            id="plans-title"
            className="font-heading text-[22px] leading-7 font-bold tracking-[-0.02em] uppercase md:text-[28px] md:leading-8"
          >
            Choose a plan
          </h2>
          <p className="text-sm leading-5 text-muted-foreground">
            Every plan includes every model. Plans differ in monthly credits and
            how many runs you can have going at once.
          </p>
        </div>
        <IntervalToggle interval={interval} onChange={setBilling} />
      </div>
      {resuming ? (
        <p role="status" className="text-sm text-q-text-secondary">
          Taking you to checkout…
        </p>
      ) : null}
      {resumeError ? (
        <p role="alert" className="text-sm text-[#ff8a8a]">
          {resumeError}
        </p>
      ) : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {PLAN_ORDER.map((id) => {
          const plan = PLANS[id]
          const paid = id !== "free"
          const current =
            viewer.signedIn &&
            viewer.plan === id &&
            (id === "free" ? !viewer.subscribed : viewer.subscribed)
          const sameInterval =
            current && (id === "free" || viewer.interval === interval)
          const monthly = plan.priceUsd.monthly
          const perMonth = interval === "annual" ? annualPerMonth(id) : monthly
          const offered = paid ? (offers?.[id]?.[interval] ?? false) : true
          const ctaVariant = plan.recommended
            ? "accent"
            : id === "free"
              ? "dark"
              : "light"
          return (
            <article
              key={id}
              aria-labelledby={`plan-${id}`}
              className={cn(
                "flex min-w-0 flex-col gap-4 rounded-3xl border bg-gradient-to-b p-4",
                CARD_TINT[id],
                plan.recommended ? "border-primary/50" : "border-white/[0.08]"
              )}
            >
              <header className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    id={`plan-${id}`}
                    className="font-heading text-2xl leading-7 font-bold tracking-[-0.04em] uppercase"
                  >
                    {plan.name}
                  </h3>
                  {paid && interval === "annual" ? (
                    <Badge tone="pink">{PERCENT}</Badge>
                  ) : null}
                  {plan.badge ? (
                    <Badge
                      tone={plan.badge === "Most popular" ? "accent" : "pink"}
                    >
                      {plan.badge}
                    </Badge>
                  ) : null}
                  {current ? (
                    <span className="rounded-md border border-white/20 px-1.5 py-0.5 text-[11px] leading-4 font-semibold">
                      Your plan
                    </span>
                  ) : null}
                </div>
                <p className="text-[13px] leading-5 text-muted-foreground">
                  {plan.tagline}
                </p>
              </header>

              <div className="flex flex-col gap-1.5 rounded-xl bg-white/5 p-3">
                <p className="flex items-center gap-1.5 text-[15px] leading-5 font-semibold">
                  <Sparkle
                    aria-hidden
                    className="size-4 fill-current text-primary"
                  />
                  {paid
                    ? `${NUMBER.format(plan.monthlyCredits)} credits/mo.`
                    : signupBonus > 0
                      ? `${NUMBER.format(signupBonus)} credits at sign-up`
                      : "Pay as you go"}
                </p>
                {paid ? (
                  equivalents(plan.monthlyCredits, examples).map((line) => (
                    <p
                      key={line}
                      className="text-[13px] leading-5 text-q-text-secondary"
                    >
                      {line}
                    </p>
                  ))
                ) : (
                  <p className="text-[13px] leading-5 text-q-text-secondary">
                    {signupBonus > 0 ? "Then buy" : "Buy"} credit packs whenever
                    you need them
                  </p>
                )}
                {paid && interval === "annual" ? (
                  <p className="text-[13px] leading-5 text-q-text-secondary">
                    The year&apos;s {NUMBER.format(plan.monthlyCredits * 12)}{" "}
                    credits arrive up front
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                {paid && interval === "annual" ? (
                  <span className="text-xl leading-7 font-bold text-[#FF005B] line-through">
                    {formatUsd(monthly)}
                  </span>
                ) : null}
                <span className="text-[28px] leading-8 font-bold tracking-[-0.02em]">
                  {formatUsd(perMonth)}
                </span>
                <span className="text-[13px] leading-5 text-muted-foreground">
                  {!paid
                    ? "forever"
                    : interval === "annual"
                      ? `per month, billed ${formatUsd(plan.priceUsd.annual)} yearly`
                      : "per month, billed monthly"}
                </span>
              </div>

              <div className="flex flex-col overflow-hidden rounded-[12px] bg-white/[0.04]">
                {id === "free" ? (
                  viewer.signedIn ? (
                    <span
                      className={cn(
                        checkoutButtonClass("dark"),
                        "cursor-default hover:bg-white/5"
                      )}
                    >
                      {current ? "Current plan" : "Included with every account"}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        gate.openSignIn(
                          "Create your free account: enter your email and we'll send a magic link."
                        )
                      }
                      className={checkoutButtonClass("dark")}
                    >
                      Sign up free
                    </button>
                  )
                ) : sameInterval ? (
                  <Link
                    href="/account/billing"
                    className={checkoutButtonClass("dark")}
                  >
                    Current plan · Manage
                  </Link>
                ) : (
                  <CheckoutButton
                    input={{ kind: "subscription", plan: id, interval }}
                    variant={ctaVariant}
                    disabled={!offered}
                    onError={(message) =>
                      setErrors((all) => ({
                        ...all,
                        [id]: message ?? undefined,
                      }))
                    }
                  >
                    {!offered
                      ? "Coming soon"
                      : viewer.subscribed
                        ? `Switch to ${plan.name}`
                        : `Get ${plan.name}`}
                  </CheckoutButton>
                )}
                <p className="px-3 py-2 text-center text-[13px] leading-5 text-q-text-secondary">
                  {paid && interval === "annual" ? (
                    <>
                      Save{" "}
                      <strong className="text-foreground">
                        {formatUsd(annualSavings(id))}
                      </strong>{" "}
                      a year
                    </>
                  ) : paid ? (
                    <>
                      Cancel any time ·{" "}
                      <button
                        type="button"
                        onClick={() => setBilling("annual")}
                        className={cn(
                          "rounded font-semibold text-foreground underline underline-offset-2",
                          FOCUS_RING
                        )}
                      >
                        Save {formatUsd(annualSavings(id))} with annual
                      </button>
                    </>
                  ) : (
                    "No card needed"
                  )}
                </p>
              </div>
              {errors[id] ? (
                <p role="alert" className="text-sm leading-5 text-[#ff8a8a]">
                  {errors[id]}
                </p>
              ) : null}

              <ul className="flex flex-col gap-2 pt-1">
                {plan.features.map((feature) => (
                  <li
                    key={feature}
                    className="flex items-start gap-2 text-[13px] leading-5"
                  >
                    <Check
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-primary"
                    />
                    {feature}
                  </li>
                ))}
              </ul>
            </article>
          )
        })}
      </div>
    </section>
  )
}
