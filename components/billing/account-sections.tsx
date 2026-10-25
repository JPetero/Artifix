import Link from "next/link"
import { ArrowUpRight, Sparkle } from "lucide-react"

import type { BillingAccount, LedgerRow } from "@/lib/billing/account"
import { BUCKET_LABELS } from "@/lib/billing/ledger-labels"
import { PLANS } from "@/lib/billing/plans"
import { cn } from "@/lib/utils"

/**
 * /account and /account/billing building blocks (brief §9): balance by
 * bucket, the plan with its renewal, and the credit history. Server-safe.
 */

const NUMBER = new Intl.NumberFormat("en-US")
const DATE = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
})
const DATE_TIME = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

export const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

export function formatDate(iso: string | null): string {
  return iso ? DATE.format(new Date(iso)) : "—"
}

export function Panel({
  title,
  action,
  children,
  className,
  id,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
  id?: string
}) {
  const heading = id ?? `panel-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`
  return (
    <section
      aria-labelledby={heading}
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 md:p-5",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id={heading}
          className="font-heading text-lg leading-6 font-bold uppercase"
        >
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function BalanceCard({ account }: { account: BillingAccount }) {
  const { credits } = account
  return (
    <Panel title="Credits">
      <p className="flex items-center gap-2 text-[34px] leading-10 font-bold tabular-nums">
        <Sparkle aria-hidden className="size-6 fill-current text-primary" />
        {NUMBER.format(credits.total)}
        <span className="sr-only"> credits</span>
      </p>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-xl bg-white/[0.04] p-3">
          <dt className="text-[13px] leading-5 text-muted-foreground">
            {BUCKET_LABELS.subscription}
          </dt>
          <dd className="text-lg leading-6 font-semibold tabular-nums">
            {NUMBER.format(credits.subscription)}
          </dd>
          <dd className="text-xs leading-4 text-muted-foreground">
            {account.plan === "free"
              ? "Come with a paid plan"
              : `Reset to ${NUMBER.format(PLANS[account.plan].monthlyCredits * (account.interval === "annual" ? 12 : 1))} each ${account.interval === "annual" ? "year" : "month"}`}
          </dd>
        </div>
        <div className="rounded-xl bg-white/[0.04] p-3">
          <dt className="text-[13px] leading-5 text-muted-foreground">
            {BUCKET_LABELS.topup}
          </dt>
          <dd className="text-lg leading-6 font-semibold tabular-nums">
            {NUMBER.format(credits.topup)}
          </dd>
          <dd className="text-xs leading-4 text-muted-foreground">
            Never expire · spent after plan credits
          </dd>
        </div>
      </dl>
      {account.isAdmin ? (
        <p className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-sm leading-5">
          Admin account: your generations are free. They are still billed to the
          platform account, and their list price is recorded.
        </p>
      ) : null}
    </Panel>
  )
}

export function planStatusLine(account: BillingAccount): string {
  if (account.plan === "free")
    return "Free plan: pay as you go with credit packs."
  const interval = account.interval === "annual" ? "annual" : "monthly"
  if (account.cancelAtPeriodEnd)
    return `Ends on ${formatDate(account.renewsAt)}. Your plan credits last until then.`
  if (account.status === "past_due")
    return "Your last payment failed. Update your card in Billing to keep your plan."
  return `Billed ${interval}. Renews on ${formatDate(account.renewsAt)}.`
}

export function PlanSummary({
  account,
  action,
}: {
  account: BillingAccount
  action?: React.ReactNode
}) {
  const plan = PLANS[account.plan]
  return (
    <Panel title="Plan" action={action}>
      <div className="flex flex-col gap-1">
        <p className="font-heading text-2xl leading-7 font-bold uppercase">
          {plan.name}
        </p>
        <p className="text-sm leading-5 text-q-text-secondary">
          {planStatusLine(account)}
        </p>
      </div>
      <ul className="grid grid-cols-1 gap-2 text-sm leading-5 sm:grid-cols-3">
        <li className="rounded-xl bg-white/[0.04] p-3">
          <span className="block text-[13px] text-muted-foreground">
            Monthly credits
          </span>
          {account.plan === "free" ? "—" : NUMBER.format(plan.monthlyCredits)}
        </li>
        <li className="rounded-xl bg-white/[0.04] p-3">
          <span className="block text-[13px] text-muted-foreground">
            Runs at once
          </span>
          {account.isAdmin
            ? `${PLANS.ultra.concurrency.image} image · ${PLANS.ultra.concurrency.video} video`
            : `${plan.concurrency.image} image · ${plan.concurrency.video} video`}
        </li>
        <li className="rounded-xl bg-white/[0.04] p-3">
          <span className="block text-[13px] text-muted-foreground">
            Credit packs
          </span>
          $1 = {plan.topupCreditsPerUsd} credits
        </li>
      </ul>
    </Panel>
  )
}

export function LedgerList({
  rows,
  emptyText = "No credit activity yet.",
}: {
  rows: LedgerRow[]
  emptyText?: string
}) {
  if (rows.length === 0)
    return (
      <p className="text-sm leading-5 text-muted-foreground">{emptyText}</p>
    )
  return (
    <ol className="flex flex-col divide-y divide-white/[0.06]">
      {rows.map((row) => (
        <li
          key={row.id}
          className="flex min-w-0 items-center justify-between gap-3 py-2.5"
        >
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm leading-5">{row.label}</span>
            <span className="text-xs leading-4 text-muted-foreground">
              <time dateTime={row.at}>
                {DATE_TIME.format(new Date(row.at))}
              </time>{" "}
              · {BUCKET_LABELS[row.bucket]}
            </span>
          </div>
          <span
            className={cn(
              "shrink-0 text-sm leading-5 font-semibold tabular-nums",
              row.delta > 0 ? "text-[#5fd39a]" : "text-foreground"
            )}
          >
            {row.delta > 0 ? "+" : "−"}
            {NUMBER.format(Math.abs(row.delta))}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function LinkPill({
  href,
  children,
}: {
  href: string
  children: React.ReactNode
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-white/5 px-3 text-sm leading-5 font-semibold hover:bg-white/10",
        FOCUS
      )}
    >
      {children}
      <ArrowUpRight aria-hidden className="size-4" />
    </Link>
  )
}
