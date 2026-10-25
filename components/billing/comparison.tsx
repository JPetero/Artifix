import { Check, Minus } from "lucide-react"

import {
  PLAN_ORDER,
  PLANS,
  annualPerMonth,
  formatUsd,
  subscriptionCreditsPerUsd,
  type PlanId,
} from "@/lib/billing/plans"

/**
 * Compare plans (ui-inventory §4.7): a table at ≥768px; below that the same
 * rows stack as one card per feature, so there is never a horizontal
 * scroll. Every value comes from lib/billing/plans.ts.
 */

type Value = string | boolean

type Row = { label: string; hint?: string; values: Record<PlanId, Value> }

const NUMBER = new Intl.NumberFormat("en-US")

function row(
  label: string,
  value: (plan: PlanId) => Value,
  hint?: string
): Row {
  const values = {} as Record<PlanId, Value>
  for (const id of PLAN_ORDER) values[id] = value(id)
  return { label, values, ...(hint ? { hint } : {}) }
}

function rows(signupBonus: number): { title: string; rows: Row[] }[] {
  return [
    {
      title: "Credits and price",
      rows: [
        row("Credits every month", (id) =>
          id === "free"
            ? signupBonus > 0
              ? `${NUMBER.format(signupBonus)} at sign-up`
              : "—"
            : NUMBER.format(PLANS[id].monthlyCredits)
        ),
        row("Price, monthly billing", (id) =>
          id === "free" ? "$0" : `${formatUsd(PLANS[id].priceUsd.monthly)}/mo`
        ),
        row("Price, annual billing", (id) =>
          id === "free" ? "$0" : `${formatUsd(annualPerMonth(id))}/mo`
        ),
        row(
          "Credits per $1 (annual)",
          (id) =>
            id === "free"
              ? "—"
              : NUMBER.format(
                  Math.floor(subscriptionCreditsPerUsd(id, "annual"))
                ),
          "Plan credits per dollar with annual billing"
        ),
        row(
          "Credit packs",
          (id) => `$1 = ${PLANS[id].topupCreditsPerUsd} credits`
        ),
      ],
    },
    {
      title: "Generation",
      rows: [
        row("Image runs at once", (id) => String(PLANS[id].concurrency.image)),
        row("Video runs at once", (id) => String(PLANS[id].concurrency.video)),
        row("Every image and video model", () => true),
        row("Credits back on failed or blocked runs", () => true),
        row("Personal library, projects and Community", () => true),
      ],
    },
    {
      title: "Credits",
      rows: [
        row(
          "Plan credits",
          (id) => (id === "free" ? "—" : "Reset each billing period"),
          "Unused plan credits do not roll over"
        ),
        row("Pack credits", () => "Never expire"),
      ],
    },
  ]
}

function Cell({ value }: { value: Value }) {
  if (value === true)
    return (
      <>
        <Check aria-hidden className="mx-auto size-4 text-primary" />
        <span className="sr-only">Included</span>
      </>
    )
  if (value === false)
    return (
      <>
        <Minus aria-hidden className="mx-auto size-4 text-[#5b5e62]" />
        <span className="sr-only">Not included</span>
      </>
    )
  return <>{value}</>
}

export function PlanComparison({ signupBonus }: { signupBonus: number }) {
  const sections = rows(signupBonus)
  return (
    <section aria-labelledby="compare-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2
          id="compare-title"
          className="font-heading text-[22px] leading-7 font-bold tracking-[-0.02em] uppercase md:text-[28px] md:leading-8"
        >
          Compare plans
        </h2>
        <p className="text-sm leading-5 text-muted-foreground">
          Everything that differs between plans, side by side.
        </p>
      </div>

      {/* ≥768: one table. */}
      <div className="hidden overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.02] md:block">
        <table className="w-full table-fixed border-collapse text-sm leading-5">
          <caption className="sr-only">Plan comparison</caption>
          <thead>
            <tr className="border-b border-white/[0.08]">
              <th
                scope="col"
                className="w-[28%] px-5 py-4 text-left font-medium text-muted-foreground"
              >
                Feature
              </th>
              {PLAN_ORDER.map((id) => (
                <th
                  key={id}
                  scope="col"
                  className="px-3 py-4 text-center font-heading text-lg leading-6 font-bold uppercase"
                >
                  {PLANS[id].name}
                </th>
              ))}
            </tr>
          </thead>
          {sections.map((section) => (
            <tbody key={section.title}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={PLAN_ORDER.length + 1}
                  className="bg-white/[0.03] px-5 py-2.5 text-left font-heading text-[15px] font-bold uppercase"
                >
                  {section.title}
                </th>
              </tr>
              {section.rows.map((item) => (
                <tr key={item.label} className="border-t border-white/[0.05]">
                  <th scope="row" className="px-5 py-3 text-left font-medium">
                    {item.label}
                    {item.hint ? (
                      <span className="block text-xs leading-4 font-normal text-muted-foreground">
                        {item.hint}
                      </span>
                    ) : null}
                  </th>
                  {PLAN_ORDER.map((id) => (
                    <td
                      key={id}
                      className="px-3 py-3 text-center text-q-text-secondary"
                    >
                      <Cell value={item.values[id]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {/* <768: stacked, one card per feature. */}
      <div className="flex flex-col gap-4 md:hidden">
        {sections.map((section) => (
          <div key={section.title} className="flex flex-col gap-2">
            <h3 className="font-heading text-base font-bold uppercase">
              {section.title}
            </h3>
            {section.rows.map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3"
              >
                <p className="text-sm leading-5 font-medium">{item.label}</p>
                {item.hint ? (
                  <p className="text-xs leading-4 text-muted-foreground">
                    {item.hint}
                  </p>
                ) : null}
                <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 text-[13px] leading-5 sm:grid-cols-2">
                  {PLAN_ORDER.map((id) => (
                    <div
                      key={id}
                      className="flex min-w-0 items-center justify-between gap-2"
                    >
                      <dt className="text-muted-foreground">
                        {PLANS[id].name}
                      </dt>
                      <dd className="min-w-0 text-right">
                        <Cell value={item.values[id]} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}
