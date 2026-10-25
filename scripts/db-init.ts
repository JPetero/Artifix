/**
 * `pnpm db:init`: creates the app's MongoDB collections and indexes (brief §6).
 * Idempotent, so it is safe to run on every deploy. Runs under Node's type
 * stripping with `--conditions=react-server` (so `server-only` resolves) and
 * reads `.env.local` when present.
 */
import { registerHooks } from "node:module"

// The app's modules use `@/` and extensionless imports (bundler resolution);
// map them to files on disk for plain Node.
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
const { closeMongoClient, getDb } = await import("../lib/db/mongo")
const { ensureIndexes } = await import("../lib/db/indexes")
const { redactConnectionString } = await import("../lib/db/redact")

async function main(): Promise<number> {
  try {
    requireEnv("MONGODB_URI")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`db:init: ${error.message}`)
      return 1
    }
    throw error
  }

  const dbName = getEnv().MONGODB_DB
  try {
    const db = await getDb()
    const { created, existing } = await ensureIndexes(db)
    console.log(`db:init: database "${dbName}" is ready.`)
    console.log(`  created ${created.length} index(es)${list(created)}`)
    console.log(`  ${existing.length} already existed${list(existing)}`)
    return 0
  } catch (error) {
    // Some driver messages quote the whole connection string, password
    // included, so credentials are masked before anything is printed.
    const name = error instanceof Error ? error.name : typeof error
    const message = redactConnectionString(
      error instanceof Error ? error.message : String(error),
      getEnv().MONGODB_URI
    )
    console.error(
      `db:init: failed on database "${dbName}": ${name}: ${message}`
    )
    return 1
  } finally {
    await closeMongoClient()
  }
}

function list(names: string[]) {
  return names.length > 0 ? `:\n    ${names.join("\n    ")}` : ""
}

process.exitCode = await main()
