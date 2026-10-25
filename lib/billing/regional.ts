import { cheapestUsdPerCredit } from "./pricing-policy"

/**
 * Country prices (decision 13.45) as Paddle `unit_price_overrides`. The US
 * list price in plans.ts is the default for every country not listed here;
 * Paddle picks the override from the buyer's location at checkout.
 *
 * No-loss guard: a regional price must still bring in at least our cheapest
 * credit (`cheapestUsdPerCredit`, Ultra annual) per credit it sells, measured
 * in USD at the reference rate below. A discount that would sell credits
 * cheaper than that is dropped (the buyer pays the US price), because every
 * floor-bound model would then run at a loss.
 *
 * PROVISIONAL: the factors and the reference rates are proposals of
 * 2026-10-26, to confirm with the owner and to check against real exchange
 * rates before the catalog is pushed (`pnpm paddle:catalog --write`). Paddle
 * does not take PHP, so the Philippines pays a USD price worth about ₱500
 * (displayed as such, charged in USD).
 */

export type RegionRounding = "99" | "49-99" | "whole"

export type Region = {
  id: string
  label: string
  /** ISO 3166-1 alpha-2 codes. */
  countries: string[]
  /** A currency Paddle supports (docs/deploy.md "Paddle checklist"). */
  currency: string
  /** Local units charged per USD of US list price. */
  factor: number
  /** Reference value of one local unit in USD (floor check only). */
  usdPerUnit: number
  rounding: RegionRounding
}

const EUROZONE = [
  "AT",
  "BE",
  "CY",
  "DE",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PT",
  "SI",
  "SK",
]

export const REGIONS: readonly Region[] = [
  {
    id: "uk",
    label: "United Kingdom",
    countries: ["GB"],
    currency: "GBP",
    factor: 0.8,
    usdPerUnit: 1.27,
    rounding: "99",
  },
  {
    id: "eu",
    label: "Eurozone",
    countries: EUROZONE,
    currency: "EUR",
    factor: 0.95,
    usdPerUnit: 1.08,
    rounding: "99",
  },
  {
    id: "au",
    label: "Australia",
    countries: ["AU"],
    currency: "AUD",
    factor: 1.5,
    usdPerUnit: 0.66,
    rounding: "99",
  },
  {
    id: "ca",
    label: "Canada",
    countries: ["CA"],
    currency: "CAD",
    factor: 1.4,
    usdPerUnit: 0.72,
    rounding: "99",
  },
  // Starter at USD 8.49, about ₱500 at ₱58.9/$ (check the rate): Paddle has
  // no PHP, so the Philippines pays a USD price.
  {
    id: "ph",
    label: "Philippines",
    countries: ["PH"],
    currency: "USD",
    factor: 0.945,
    usdPerUnit: 1,
    rounding: "49-99",
  },
  {
    id: "in",
    label: "India",
    countries: ["IN"],
    currency: "INR",
    factor: 65,
    usdPerUnit: 0.0119,
    rounding: "whole",
  },
  {
    id: "br",
    label: "Brazil",
    countries: ["BR"],
    currency: "BRL",
    factor: 4.2,
    usdPerUnit: 0.18,
    rounding: "99",
  },
  // Paddle's lira support is unconfirmed: a USD price.
  {
    id: "tr",
    label: "Türkiye",
    countries: ["TR"],
    currency: "USD",
    factor: 0.8,
    usdPerUnit: 1,
    rounding: "49-99",
  },
]

/** Psychological rounding: x.99, the nearer of x.49 / x.99, or a whole x9. */
export function roundPrice(amount: number, rounding: RegionRounding): number {
  if (rounding === "whole") return Math.max(9, Math.round(amount / 10) * 10 - 1)
  if (rounding === "49-99") {
    const options = [
      Math.floor(amount) - 0.01,
      Math.floor(amount) + 0.49,
      Math.floor(amount) + 0.99,
    ]
    return Number(
      options
        .reduce((a, b) => (Math.abs(b - amount) < Math.abs(a - amount) ? b : a))
        .toFixed(2)
    )
  }
  return Number((Math.round(amount) - 0.01).toFixed(2))
}

export type PriceOverride = {
  country_codes: string[]
  unit_price: { amount: string; currency_code: string }
}

/** A regional price, or null when the guard rejects it. */
export function regionalPrice(
  region: Region,
  usd: number,
  credits: number,
  floor: number = cheapestUsdPerCredit()
): number | null {
  const local = roundPrice(usd * region.factor, region.rounding)
  if (credits > 0 && (local * region.usdPerUnit) / credits < floor) return null
  return local
}

/** Paddle overrides for a US list price that sells `credits` credits (0 = no credits, e.g. local tools). */
export function regionalOverrides(
  usd: number,
  credits: number
): PriceOverride[] {
  const floor = cheapestUsdPerCredit()
  return REGIONS.flatMap((region) => {
    const local = regionalPrice(region, usd, credits, floor)
    if (local === null) return []
    return [
      {
        country_codes: region.countries,
        unit_price: {
          amount: String(Math.round(local * 100)),
          currency_code: region.currency,
        },
      },
    ]
  })
}
