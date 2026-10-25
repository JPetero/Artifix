/**
 * `pnpm db:dev`: a persistent single-node MongoDB replica set for LOCAL
 * development only (production uses Atlas, brief §6). It runs the mongod
 * binary that mongodb-memory-server already caches, on 127.0.0.1:27017 with
 * the wiredTiger engine and its data in `.data/mongo`, so data survives
 * restarts. Transactions (the credit ledger) need the replica set.
 *
 * Ctrl+C (or SIGTERM) stops mongod cleanly and keeps the data. Delete
 * `.data/mongo` to start from an empty database.
 *
 * Options: `--port <n>` (default 27017), `--dbPath <dir>`.
 */
import { mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { MongoMemoryReplSet } from "mongodb-memory-server"

const REPLICA_SET = "artifix-dev"
const defaultDbPath = fileURLToPath(new URL("../.data/mongo", import.meta.url))

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "27017" },
    dbPath: { type: "string", default: defaultDbPath },
  },
})
const port = Number(values.port)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`db:dev: --port must be a TCP port, got "${values.port}".`)
  process.exit(1)
}
const dbPath = values.dbPath
mkdirSync(dbPath, { recursive: true })

let replSet
try {
  replSet = await MongoMemoryReplSet.create({
    replSet: {
      name: REPLICA_SET,
      count: 1,
      storageEngine: "wiredTiger",
    },
    instanceOpts: [
      {
        port,
        ip: "127.0.0.1",
        dbPath,
        storageEngine: "wiredTiger",
      },
    ],
  })
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`db:dev: could not start MongoDB on port ${port}: ${message}`)
  console.error(
    "Is db:dev (or another mongod) already running on this port or data folder? Stop it, or pass --port / --dbPath."
  )
  process.exit(1)
}

const uri = `mongodb://127.0.0.1:${port}/?replicaSet=${REPLICA_SET}&directConnection=true`
console.log("db:dev: local MongoDB replica set is running (development only).")
console.log(`  data:  ${dbPath}`)
console.log(`  URI:   ${uri}`)
console.log("  Put the URI in .env.local as MONGODB_URI. Ctrl+C stops it.")

let stopping = false
async function stop(signal) {
  if (stopping) return
  stopping = true
  console.log(`\ndb:dev: ${signal} received, stopping MongoDB (data is kept)…`)
  try {
    // doCleanup: false keeps dbPath; mongod shuts down and flushes wiredTiger.
    await replSet.stop({ doCleanup: false, force: false })
    console.log("db:dev: stopped.")
    process.exit(0)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`db:dev: stop failed: ${message}`)
    process.exit(1)
  }
}
process.on("SIGINT", () => void stop("SIGINT"))
process.on("SIGTERM", () => void stop("SIGTERM"))
process.on("SIGBREAK", () => void stop("SIGBREAK"))
