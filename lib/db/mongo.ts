import "server-only"

import { MongoClient, type Db } from "mongodb"

import { getEnv, isFeatureConfigured, requireEnv } from "@/lib/env"

/**
 * One shared MongoClient per process (brief §5, §6). Nothing connects at import
 * time, so builds and signed-out pages work without MONGODB_URI. Development
 * keeps the client on globalThis so HMR reloads reuse the same pool.
 */

type MongoCache = { promise?: Promise<MongoClient> }

const globalForMongo = globalThis as typeof globalThis & {
  __artifixMongo?: MongoCache
}
const processCache: MongoCache = {}

function cache(): MongoCache {
  if (process.env.NODE_ENV === "production") return processCache
  globalForMongo.__artifixMongo ??= {}
  return globalForMongo.__artifixMongo
}

async function connect(): Promise<MongoClient> {
  const { MONGODB_URI } = requireEnv("MONGODB_URI")
  const client = new MongoClient(MONGODB_URI, { appName: "artifix-studio" })
  return client.connect()
}

/** The connected shared client; the first call connects. A failed connect is retried on the next call. */
export function getMongoClient(): Promise<MongoClient> {
  const store = cache()
  if (!store.promise) {
    const promise = connect()
    store.promise = promise
    promise.catch(() => {
      if (store.promise === promise) store.promise = undefined
    })
  }
  return store.promise
}

/** The app database (MONGODB_DB). */
export async function getDb(): Promise<Db> {
  const client = await getMongoClient()
  return client.db(getEnv().MONGODB_DB)
}

/** True when MONGODB_URI is set and valid; does not connect. */
export function isDatabaseConfigured(): boolean {
  return isFeatureConfigured("database")
}

/** For `MongoDBAdapter(mongoClientPromise)` (Phase 2): the adapter calls it lazily. */
export function mongoClientPromise(): Promise<MongoClient> {
  return getMongoClient()
}

/** Closes the shared client (scripts and tests); the next call reconnects. */
export async function closeMongoClient(): Promise<void> {
  const store = cache()
  const promise = store.promise
  store.promise = undefined
  if (!promise) return
  const client = await promise.catch(() => undefined)
  await client?.close()
}
