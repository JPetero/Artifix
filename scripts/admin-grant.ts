/**
 * `pnpm admin:grant <email>` makes an existing account an admin, directly in
 * the database (decision 13.28). `pnpm admin:grant <email> --revoke` makes it
 * a user again. A grant made here is "manual": ADMIN_EMAILS never demotes
 * it. Admins generate without spending credits; every run is still billed
 * to the Higgsfield account. Runs like db:init and reads `.env.local`.
 */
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

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { revoke: { type: "boolean", default: false } },
  })
  const email = positionals[0]?.trim().toLowerCase()
  if (!email || !email.includes("@")) {
    console.error("Usage: pnpm admin:grant <email> [--revoke]")
    return 1
  }
  try {
    requireEnv("MONGODB_URI")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`admin:grant: ${error.message}`)
      return 1
    }
    throw error
  }
  try {
    const { users } = await getCollections()
    const result = values.revoke
      ? await users.updateOne(
          { email },
          { $set: { role: "user" }, $unset: { adminSource: "" } }
        )
      : await users.updateOne(
          { email },
          { $set: { role: "admin", adminSource: "manual" } }
        )
    if (result.matchedCount === 0) {
      console.error(
        "admin:grant: no account with that email. Sign in once first, then run this again."
      )
      return 1
    }
    console.log(
      values.revoke
        ? `admin:grant: ${email} is a user again.`
        : `admin:grant: ${email} is an admin (generations are free; they still bill the Higgsfield account).`
    )
    return 0
  } catch (error) {
    console.error(
      `admin:grant: failed: ${error instanceof Error ? error.name : typeof error}`
    )
    return 1
  } finally {
    await closeMongoClient()
  }
}

process.exitCode = await main()
