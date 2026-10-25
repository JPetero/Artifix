/**
 * `pnpm db:seed:presets`: upserts the launch effects (lib/presets/seed-data.ts)
 * into the `presets` collection by slug. Idempotent, so it is safe to run on
 * every deploy; each preset is validated against the model catalog first and
 * nothing is written when one fails. Runs under Node's type stripping with
 * `--conditions=react-server` (so `server-only` resolves) and reads
 * `.env.local` when present. Run `pnpm db:init` first for the indexes.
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
const { closeMongoClient } = await import("../lib/db/mongo")
const { getCollections } = await import("../lib/db/collections")
const { redactConnectionString } = await import("../lib/db/redact")
const { seedPresets } = await import("../lib/presets/seed")

async function main(): Promise<number> {
  try {
    requireEnv("MONGODB_URI")
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`db:seed:presets: ${error.message}`)
      return 1
    }
    throw error
  }

  try {
    const { presets } = await getCollections()
    const { inserted, updated, unchanged } = await seedPresets(presets)
    console.log(
      `db:seed:presets: database "${getEnv().MONGODB_DB}" has ${inserted.length + updated.length + unchanged.length} seeded effects.`
    )
    console.log(`  inserted ${inserted.length}${list(inserted)}`)
    console.log(`  updated ${updated.length}${list(updated)}`)
    console.log(`  unchanged ${unchanged.length}`)
    return 0
  } catch (error) {
    // Driver messages can quote the connection string, password included.
    const message = error instanceof Error ? error.message : String(error)
    console.error(
      `db:seed:presets failed: ${redactConnectionString(message, process.env.MONGODB_URI)}`
    )
    return 1
  } finally {
    await closeMongoClient()
  }
}

function list(items: string[]): string {
  return items.length > 0 ? `: ${items.join(", ")}` : ""
}

process.exitCode = await main()
