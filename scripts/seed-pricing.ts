/**
 * `pnpm db:seed:pricing`: builds `model_pricing` for every catalog model and
 * workflow from the public console price list snapshot (decision 13.13,
 * docs/research/console-2026-10-24/pricing-p1.json, the sale column) and
 * writes it, with Higgsfield's consumer prices as each model's `reference`
 * (docs/research/higgsfield-consumer-prices.json, decision 13.31: the base
 * of the 30%-under target). Idempotent: unchanged documents are left alone
 * and owner overrides (`overriddenAt`, set by /admin) keep their rules
 * (only their consumer reference follows the seed). Models with no
 * derivable price are written `enabled: false` (hidden) and listed.
 *
 * Runs under Node's type stripping with `--conditions=react-server` and
 * reads `.env.local` when present. `--dry-run` prints the rules only.
 */
import { readFile } from "node:fs/promises"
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

const { ConfigError, getEnv, requireEnv } = await import("../lib/env")
const { closeMongoClient } = await import("../lib/db/mongo")
const { getCollections } = await import("../lib/db/collections")
const { redactConnectionString } = await import("../lib/db/redact")
const { MODELS } = await import("../generation/catalog")
const { buildPricingSeed } = await import("../lib/billing/pricing-seed")
const { applyPricingSeed } = await import("../lib/billing/pricing-store")
const { fromPrice } = await import("../lib/billing/price")
const { pricingConversion } = await import("../lib/billing/pricing-policy")

const SNAPSHOT = new URL(
  "../docs/research/console-2026-10-24/pricing-p1.json",
  import.meta.url
)
const CONSUMER = new URL(
  "../docs/research/higgsfield-consumer-prices.json",
  import.meta.url
)

async function main(): Promise<number> {
  const dryRun = process.argv.includes("--dry-run")
  const snapshot = JSON.parse(await readFile(SNAPSHOT, "utf8"))
  const consumer = JSON.parse(await readFile(CONSUMER, "utf8"))
  const report = buildPricingSeed(snapshot, MODELS, consumer)
  const env = getEnv()
  const rules = {
    ...pricingConversion({
      markup: env.CREDIT_MARKUP,
      creditUsd: env.CREDIT_USD_VALUE,
    }),
    models: Object.fromEntries(
      report.docs.map((doc) => [
        doc.modelId,
        {
          enabled: doc.enabled,
          rule: doc.rule,
          workflows: doc.workflows,
          ...(doc.reference ? { reference: doc.reference } : {}),
        },
      ])
    ),
  }
  console.log(
    `db:seed:pricing: ${report.docs.length} models from the ${SNAPSHOT.pathname.split("/").slice(-2).join("/")} snapshot (${rules.targetShare * 100}% of Higgsfield's consumer price where referenced, else markup ${rules.markup}; floor ${rules.floorCreditsPerUsd.toFixed(2)} credits per API $; $${rules.creditUsd} per credit)`
  )
  for (const doc of report.docs) {
    const from = fromPrice(doc.modelId, rules)
    console.log(
      `  ${doc.enabled ? "+" : "-"} ${doc.modelId}: ${from ? `from ${from.credits} credits ($${from.usd})` : "no price"}${doc.reference ? "" : " (no consumer reference)"}`
    )
  }
  if (report.hidden.length > 0) {
    console.log("  hidden (no derivable price):")
    for (const { modelId, reason } of report.hidden)
      console.log(`    ${modelId}: ${reason}`)
  }
  if (dryRun) return 0

  try {
    requireEnv("MONGODB_URI")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`db:seed:pricing: ${error.message}`)
      return 1
    }
    throw error
  }
  try {
    const { modelPricing } = await getCollections()
    const result = await applyPricingSeed(modelPricing, report.docs)
    console.log(
      `db:seed:pricing: inserted ${result.inserted.length}, updated ${result.updated.length}, unchanged ${result.unchanged.length}, owner overrides kept ${result.overridden.length}.`
    )
    if (result.overridden.length > 0)
      console.log(`  kept: ${result.overridden.join(", ")}`)
    return 0
  } catch (error) {
    const name = error instanceof Error ? error.name : typeof error
    const message = redactConnectionString(
      error instanceof Error ? error.message : String(error),
      getEnv().MONGODB_URI
    )
    console.error(`db:seed:pricing: failed: ${name}: ${message}`)
    return 1
  } finally {
    await closeMongoClient()
  }
}

process.exitCode = await main()
