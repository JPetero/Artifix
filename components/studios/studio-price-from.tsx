"use client"

import { useMemo } from "react"

import { fromPrice } from "@/lib/billing/price"
import { usePricingRules } from "@/lib/billing/use-pricing"

/**
 * "from ✦N": the cheapest starting price among a studio's models, from the
 * same pricing rules the Generate buttons use. Hidden while the rules load
 * and when none of the models has a price.
 */
export function StudioPriceFrom({
  models,
  className,
}: {
  models: readonly string[]
  className?: string
}) {
  const { rules } = usePricingRules()
  const credits = useMemo(() => {
    if (!rules) return null
    const prices = models.flatMap((model) => {
      const price = fromPrice(model, rules)
      return price ? [price.credits] : []
    })
    return prices.length ? Math.min(...prices) : null
  }, [models, rules])
  if (credits === null) return null
  return (
    <span className={className}>from ✦ {credits.toLocaleString("en-US")}</span>
  )
}
