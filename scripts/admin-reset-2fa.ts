/**
 * `pnpm admin:reset-2fa <email>` (decision 13.37), the break-glass: clears
 * the account's authenticator and recovery codes and revokes every session.
 * The two-factor requirement stays; the next sign-in needs a new setup code
 * (`pnpm admin:2fa-bootstrap`).
 */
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
const { closeMongoClient, getDb } = await import("../lib/db/mongo")
const { getCollections } = await import("../lib/db/collections")
const twoFactor = await import("../lib/auth/two-factor")

async function main(): Promise<number> {
  const email = process.argv[2]?.trim().toLowerCase()
  if (!email || !email.includes("@")) {
    console.error("Usage: pnpm admin:reset-2fa <email>")
    return 1
  }
  try {
    requireEnv("MONGODB_URI")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`admin:reset-2fa: ${error.message}`)
      return 1
    }
    throw error
  }
  try {
    const { users } = await getCollections()
    const user = await users.findOne({ email })
    if (!user) {
      console.error(
        `admin:reset-2fa: no account for ${email}. Sign in with that email once first.`
      )
      return 1
    }
    const userId = user._id.toHexString()
    const db = await getDb()
    await twoFactor.resetTwoFactor(userId, { db })
    console.info(`Two-factor reset for ${email}; every session was signed out.`)
    return 0
  } finally {
    await closeMongoClient()
  }
}

process.exitCode = await main()
