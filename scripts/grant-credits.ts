/**
 * `pnpm db:grant-credits --email <address> --credits <n> [--bucket topup|subscription] [--note "..."]`
 *
 * An operator's credit adjustment through the ledger (`admin_adjust`, the
 * same helper the /admin page will use): for local testing without Paddle
 * and for support fixes. A negative amount removes credits, never below 0.
 * Runs under Node's type stripping and reads `.env.local` when present.
 */
import { randomUUID } from "node:crypto"
import { registerHooks } from "node:module"
import { parseArgs } from "node:util"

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
const { closeMongoClient } = await import("../lib/db/mongo")
const { getCollections } = await import("../lib/db/collections")
const { adjustCredits, getBalance, LedgerError } =
  await import("../lib/billing/ledger")

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      credits: { type: "string" },
      bucket: { type: "string", default: "topup" },
      note: { type: "string", default: "Operator adjustment (CLI)" },
    },
  })
  const credits = Number(values.credits)
  const bucket = values.bucket === "subscription" ? "subscription" : "topup"
  if (!values.email || !Number.isSafeInteger(credits) || credits === 0) {
    console.error(
      "Usage: pnpm db:grant-credits --email <address> --credits <n> [--bucket topup|subscription] [--note text]"
    )
    return 1
  }
  try {
    requireEnv("MONGODB_URI")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`db:grant-credits: ${error.message}`)
      return 1
    }
    throw error
  }
  try {
    const { users } = await getCollections()
    const user = await users.findOne(
      { email: values.email.trim().toLowerCase() },
      { projection: { _id: 1 } }
    )
    if (!user) {
      console.error("db:grant-credits: no user with that email.")
      return 1
    }
    const userId = user._id.toHexString()
    await adjustCredits({
      userId,
      delta: credits,
      bucket,
      note: values.note ?? "Operator adjustment (CLI)",
      adminId: "cli",
      refId: randomUUID(),
    })
    const balance = await getBalance(userId)
    console.log(
      `db:grant-credits: ${credits > 0 ? "added" : "removed"} ${Math.abs(credits)} ${bucket} credits. Balance: ${balance?.subscription ?? 0} plan + ${balance?.topup ?? 0} pack = ${balance?.total ?? 0}.`
    )
    return 0
  } catch (error) {
    if (error instanceof LedgerError) {
      console.error(`db:grant-credits: ${error.message}`)
      return 1
    }
    console.error(
      `db:grant-credits: failed: ${error instanceof Error ? error.name : typeof error}`
    )
    return 1
  } finally {
    await closeMongoClient()
  }
}

process.exitCode = await main()
