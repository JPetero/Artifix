"use client"

import { useId, useState } from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

import { FOCUS_RING } from "./checkout-button"

/** The pricing FAQ (ui-inventory §4.7): one item open at a time, the first open on load. */

export type FaqItem = { question: string; answer: React.ReactNode }

export function PricingFaq({ items }: { items: FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(0)
  const base = useId()
  return (
    <section
      aria-labelledby={`${base}-title`}
      className="mx-auto flex w-full max-w-[640px] flex-col gap-5"
    >
      <h2
        id={`${base}-title`}
        className="text-center font-heading text-[26px] leading-8 font-bold tracking-[-0.02em] uppercase md:text-[36px] md:leading-[44px]"
      >
        Questions
      </h2>
      <div className="flex flex-col gap-3">
        {items.map((item, index) => {
          const expanded = open === index
          const panel = `${base}-panel-${index}`
          const button = `${base}-button-${index}`
          return (
            <div
              key={item.question}
              className="rounded-xl border border-white/[0.08] bg-white/[0.02]"
            >
              <h3>
                <button
                  id={button}
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panel}
                  onClick={() => setOpen(expanded ? null : index)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl px-4 py-4 text-left text-base leading-6 font-semibold",
                    FOCUS_RING
                  )}
                >
                  {item.question}
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      "size-5 shrink-0 transition-transform motion-reduce:transition-none",
                      expanded && "rotate-180"
                    )}
                  />
                </button>
              </h3>
              <div
                id={panel}
                role="region"
                aria-labelledby={button}
                hidden={!expanded}
                className="px-4 pb-4 text-[15px] leading-6 text-muted-foreground"
              >
                {item.answer}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
