/**
 * `pnpm paddle:catalog` (docs/deploy.md "Paddle checklist" step 2): creates
 * the Paddle products and prices that lib/billing/plans.ts expects, in the
 * account PADDLE_API_KEY belongs to, and prints the nine PADDLE_PRICE_*
 * lines. Idempotent: every product and price carries
 * `custom_data.artifix_key`, and existing ones are reused, never duplicated.
 *
 *   pnpm paddle:catalog --dry-run   list what exists and what would be made
 *   pnpm paddle:catalog             create what is missing, print the ids
 *   pnpm paddle:catalog --write     also set the PADDLE_PRICE_* lines in .env.local
 *
 * Production (PADDLE_ENV=production) also needs --live, since those prices
 * sell for real. A price whose amount or cycle no longer matches plans.ts is
 * reported, not changed: archive it in the dashboard and run again.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { registerHooks } from "node:module"

const root = new URL("../", import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), root).href
      : specifier
    try {
      return nextResolve(target, context)
    } catch (error) {
      const local = target.startsWith(".") || target.startsWith("file:")
      const code = (error as NodeJS.ErrnoException).code
      if (!local) throw error
      if (code === "ERR_UNSUPPORTED_DIR_IMPORT") {
        return nextResolve(`${target}/index.ts`, context)
      }
      if (code === "ERR_MODULE_NOT_FOUND") {
        return nextResolve(`${target}.ts`, context)
      }
      throw error
    }
  },
})

const { ConfigError, requireEnv } = await import("../lib/env")
const { PACK_ENV, PLAN_ENV, paddleEnvironment, paddleRequest, PaddleApiError } =
  await import("../lib/billing/paddle")
const {
  PAID_PLAN_IDS,
  PLAN_IDS,
  PLANS,
  planAllowance,
  TOPUP_PACK_IDS,
  TOPUP_PACKS,
} = await import("../lib/billing/plans")
const { regionalOverrides } = await import("../lib/billing/regional")

type Cycle = { interval: "month" | "year"; frequency: number } | null

type Wanted = {
  /** custom_data.artifix_key of the price. */
  key: string
  envName: string
  productKey: string
  productName: string
  productDescription: string
  name: string
  description: string
  cents: number
  cycle: Cycle
  /** Credits this price sells (the regional no-loss guard). */
  credits: number
}

type PaddleProduct = {
  id: string
  name: string
  custom_data: Record<string, unknown> | null
}

type PaddlePrice = {
  id: string
  product_id: string
  unit_price: { amount: string; currency_code: string }
  billing_cycle: Cycle
  unit_price_overrides?: Override[]
  custom_data: Record<string, unknown> | null
}

type Override = ReturnType<typeof regionalOverrides>[number]

/** Order-independent comparison of two override lists. */
function sameOverrides(a: Override[] = [], b: Override[] = []): boolean {
  const norm = (list: Override[]) =>
    list
      .map(
        (o) =>
          `${[...o.country_codes].sort().join(",")}=${o.unit_price.currency_code}${o.unit_price.amount}`
      )
      .sort()
      .join(";")
  return norm(a) === norm(b)
}

const overridesFor = (item: Wanted) =>
  regionalOverrides(item.cents / 100, item.credits)

const cents = (usd: number) => Math.round(usd * 100)

function wantedPrices(): Wanted[] {
  const plans = PAID_PLAN_IDS.flatMap((plan): Wanted[] => {
    const { name, priceUsd } = PLANS[plan]
    const product = {
      productKey: `plan.${plan}`,
      productName: `Artifix ${name}`,
      productDescription: `The ${name} plan: monthly credits for AI image, video and audio generation on Artifix.`,
    }
    return [
      {
        ...product,
        key: `plan.${plan}.monthly`,
        envName: PLAN_ENV[plan].monthly,
        name: `${name} monthly`,
        description: `Artifix ${name}, billed monthly`,
        cents: cents(priceUsd.monthly),
        cycle: { interval: "month", frequency: 1 },
        credits: planAllowance(plan, "monthly"),
      },
      {
        ...product,
        key: `plan.${plan}.annual`,
        envName: PLAN_ENV[plan].annual,
        name: `${name} yearly`,
        description: `Artifix ${name}, billed yearly`,
        cents: cents(priceUsd.annual),
        cycle: { interval: "year", frequency: 1 },
        credits: planAllowance(plan, "annual"),
      },
    ]
  })
  const packs = TOPUP_PACK_IDS.map((pack): Wanted => ({
    key: `topup.${pack}`,
    envName: PACK_ENV[pack],
    productKey: "topup",
    productName: "Artifix Credit pack",
    productDescription:
      "A one-time pack of Artifix credits for AI image, video and audio generation. Top-up credits never expire.",
    name: TOPUP_PACKS[pack].name,
    description: `Artifix ${TOPUP_PACKS[pack].name.toLowerCase()}`,
    cents: cents(TOPUP_PACKS[pack].priceUsd),
    cycle: null,
    // The most credits this pack can bring (the best plan's top-up rate).
    credits:
      TOPUP_PACKS[pack].priceUsd *
      Math.max(...PLAN_IDS.map((plan) => PLANS[plan].topupCreditsPerUsd)),
  }))
  return [...plans, ...packs]
}

const keyOf = (item: { custom_data: Record<string, unknown> | null }) =>
  typeof item.custom_data?.artifix_key === "string"
    ? item.custom_data.artifix_key
    : undefined

function sameCycle(a: Cycle, b: Cycle): boolean {
  if (!a || !b) return a === b
  return a.interval === b.interval && a.frequency === b.frequency
}

/** Sets or adds `NAME=value` lines in .env.local, leaving every other line as it is. */
function writeEnvLines(lines: Map<string, string>): void {
  const file = new URL(".env.local", root)
  const text = readFileSync(file, "utf8")
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const rows = text.split(/\r?\n/)
  const left = new Map(lines)
  const out = rows.map((row) => {
    const name = row.slice(0, row.indexOf("="))
    if (row.includes("=") && left.has(name)) {
      const value = left.get(name)!
      left.delete(name)
      return `${name}=${value}`
    }
    return row
  })
  while (out.length && out[out.length - 1] === "") out.pop()
  if (left.size) {
    out.push("", "# Paddle price ids (pnpm paddle:catalog --write)")
    for (const [name, value] of left) out.push(`${name}=${value}`)
  }
  writeFileSync(file, out.join(eol) + eol)
}

async function main(): Promise<number> {
  const args = new Set(process.argv.slice(2))
  const dryRun = args.has("--dry-run")
  try {
    requireEnv("PADDLE_API_KEY")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(
        `paddle:catalog: ${error.message} Add the sandbox API key from sandbox-vendors.paddle.com (Developer tools → Authentication) to .env.local first.`
      )
      return 1
    }
    throw error
  }
  const environment = paddleEnvironment()
  if (environment === "production" && !args.has("--live")) {
    console.error(
      "paddle:catalog: PADDLE_ENV is production. These prices sell for real; pass --live to create them."
    )
    return 1
  }

  const wanted = wantedPrices()
  const products = await paddleRequest<PaddleProduct[]>(
    "GET",
    "/products?status=active&per_page=200"
  )
  const prices = await paddleRequest<PaddlePrice[]>(
    "GET",
    "/prices?status=active&per_page=200"
  )
  const productByKey = new Map(
    products.flatMap((p) => (keyOf(p) ? [[keyOf(p)!, p] as const] : []))
  )
  const priceByKey = new Map(
    prices.flatMap((p) => (keyOf(p) ? [[keyOf(p)!, p] as const] : []))
  )

  console.log(
    `paddle:catalog: ${environment}, ${wanted.length} prices wanted${dryRun ? " (dry run)" : ""}.`
  )
  const ids = new Map<string, string>()
  let mismatched = 0
  for (const item of wanted) {
    const amount = `$${(item.cents / 100).toFixed(2)}${item.cycle ? ` every 1 ${item.cycle.interval}` : " one-time"}`
    const existing = priceByKey.get(item.key)
    if (existing) {
      const ok =
        existing.unit_price.amount === String(item.cents) &&
        existing.unit_price.currency_code === "USD" &&
        sameCycle(existing.billing_cycle, item.cycle)
      if (!ok) mismatched += 1
      const overrides = overridesFor(item)
      const sync =
        ok && !sameOverrides(existing.unit_price_overrides, overrides)
      if (sync && !dryRun)
        await paddleRequest("PATCH", `/prices/${existing.id}`, {
          unit_price_overrides: overrides,
        })
      console.log(
        `  ${item.key.padEnd(20)} exists   ${existing.id}${ok ? "" : `  MISMATCH: plans.ts wants ${amount}`}${sync ? (dryRun ? "  (country prices would update)" : "  country prices updated") : ""}`
      )
      ids.set(item.envName, existing.id)
      continue
    }
    if (dryRun) {
      console.log(
        `  ${item.key.padEnd(20)} missing  would create ${amount} + ${overridesFor(item).length} country prices`
      )
      continue
    }
    let product = productByKey.get(item.productKey)
    if (!product) {
      product = await paddleRequest<PaddleProduct>("POST", "/products", {
        name: item.productName,
        description: item.productDescription,
        tax_category: "standard",
        custom_data: { artifix_key: item.productKey },
      })
      productByKey.set(item.productKey, product)
      console.log(`  product ${item.productName} created ${product.id}`)
    }
    const price = await paddleRequest<PaddlePrice>("POST", "/prices", {
      product_id: product.id,
      name: item.name,
      description: item.description,
      unit_price: { amount: String(item.cents), currency_code: "USD" },
      billing_cycle: item.cycle,
      tax_mode: "account_setting",
      quantity: { minimum: 1, maximum: 1 },
      unit_price_overrides: overridesFor(item),
      custom_data: { artifix_key: item.key },
    })
    ids.set(item.envName, price.id)
    console.log(`  ${item.key.padEnd(20)} created  ${price.id}  ${amount}`)
  }

  if (ids.size) {
    console.log("\n.env.local:")
    for (const [name, id] of ids) console.log(`${name}=${id}`)
  }
  if (args.has("--write") && !dryRun && ids.size === wanted.length) {
    writeEnvLines(ids)
    console.log("\nWrote the price ids to .env.local. Restart pnpm dev.")
  }
  if (mismatched) {
    console.error(
      `\npaddle:catalog: ${mismatched} price(s) differ from plans.ts; checkout will refuse them. Archive them in the dashboard and run again.`
    )
    return 1
  }
  return 0
}

try {
  process.exitCode = await main()
} catch (error) {
  if (error instanceof PaddleApiError) {
    console.error(
      `paddle:catalog: Paddle answered ${error.message}. Check that PADDLE_API_KEY belongs to PADDLE_ENV and may write products and prices.`
    )
    process.exitCode = 1
  } else throw error
}
