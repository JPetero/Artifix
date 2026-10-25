import Link from "next/link"

import { FOCUS } from "@/components/billing/account-sections"
import { cn } from "@/lib/utils"

/**
 * Shared /admin building blocks (brief §9). Server-safe; dense tables and
 * plain GET filter forms so every list works without client JavaScript.
 */

export { FOCUS, Panel } from "@/components/billing/account-sections"

const NUMBER = new Intl.NumberFormat("en-US")
const DATE_TIME = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
})
const DATE = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})

export function formatNumber(value: number): string {
  return NUMBER.format(value)
}

export function formatDateTime(iso: string | null): string {
  return iso ? DATE_TIME.format(new Date(iso)) : "—"
}

export function formatDay(iso: string | null): string {
  return iso ? DATE.format(new Date(iso)) : "—"
}

/** Text inputs and selects in filter forms (the Quanta field surface). */
export const FIELD = cn(
  "h-9 min-w-0 rounded-[10px] border border-white/[0.08] bg-white/5 px-3 text-sm leading-5 text-foreground placeholder:text-muted-foreground",
  FOCUS
)

export const TEXTAREA = cn(
  "min-h-20 w-full rounded-[10px] border border-white/[0.08] bg-white/5 px-3 py-2 text-sm leading-5 text-foreground placeholder:text-muted-foreground",
  FOCUS
)

/** JSON fields (preset settings and inputs). */
export const CODE_AREA = cn(TEXTAREA, "font-mono text-[13px]")

/** Secondary pill (links and buttons that are not the page's primary action). */
export const PILL = cn(
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-white/5 px-3 text-sm leading-5 font-semibold hover:bg-white/10 disabled:pointer-events-none disabled:opacity-50",
  FOCUS
)

/** The page's primary action (cerulean). */
export const PRIMARY = cn(
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-primary px-3 text-sm leading-5 font-semibold text-primary-foreground hover:bg-primary/85 disabled:pointer-events-none disabled:opacity-50",
  FOCUS
)

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[32px] md:leading-9">
          {title}
        </h1>
        {description ? (
          <p className="text-sm leading-5 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </header>
  )
}

export function StatCard({
  label,
  value,
  detail,
  href,
}: {
  label: string
  value: string
  detail?: string
  href?: string
}) {
  const body = (
    <>
      <span className="text-[13px] leading-5 text-muted-foreground">
        {label}
      </span>
      <span className="text-2xl leading-8 font-bold tabular-nums">{value}</span>
      {detail ? (
        <span className="text-xs leading-4 text-muted-foreground">
          {detail}
        </span>
      ) : null}
    </>
  )
  const box =
    "flex min-w-0 flex-col gap-0.5 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4"
  if (!href) return <div className={box}>{body}</div>
  return (
    <Link href={href} className={cn(box, "hover:bg-white/[0.05]", FOCUS)}>
      {body}
    </Link>
  )
}

const TONES = {
  neutral: "bg-white/[0.06] text-foreground",
  good: "bg-[#5fd39a]/15 text-[#5fd39a]",
  warn: "bg-[#f5b94a]/15 text-[#f5b94a]",
  bad: "bg-[#ff6b6b]/15 text-[#ff8a8a]",
  info: "bg-primary/15 text-primary",
} as const

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: keyof typeof TONES
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-md px-1.5 text-[11px] leading-4 font-semibold whitespace-nowrap",
        TONES[tone]
      )}
    >
      {children}
    </span>
  )
}

export function statusTone(status: string): keyof typeof TONES {
  if (status === "completed") return "good"
  if (status === "failed" || status === "nsfw") return "bad"
  if (status === "canceled") return "neutral"
  return "info"
}

/** A horizontally scrollable table frame (narrow screens scroll the table, not the page). */
export function TableFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm leading-5">
        {children}
      </table>
    </div>
  )
}

export const TH =
  "border-b border-white/[0.08] px-2 py-2 text-[12px] leading-4 font-semibold tracking-wide whitespace-nowrap text-muted-foreground uppercase first:pl-0"
export const TD =
  "border-b border-white/[0.05] px-2 py-2.5 align-top first:pl-0"

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="py-6 text-sm leading-5 text-muted-foreground">{children}</p>
  )
}

/** "Older →" pagination, keeping the current filters. */
export function NextPageLink({
  href,
  label = "Older",
}: {
  href: string | null
  label?: string
}) {
  if (!href) return null
  return (
    <div className="flex justify-end">
      <Link href={href} className={PILL}>
        {label} →
      </Link>
    </div>
  )
}

/** Builds `path?k=v` from the defined, non-empty values. */
export function hrefWith(
  path: string,
  params: Record<string, string | null | undefined>
): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params))
    if (value) query.set(key, value)
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

export type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>

export function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}
