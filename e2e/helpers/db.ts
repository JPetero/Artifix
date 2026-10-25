import { MongoClient, ObjectId, type Db } from "mongodb"

import { E2E } from "../stack/config"

/**
 * Direct access to the E2E database, for assertions on state the UI does
 * not show (ledger entries, refunds) and for fixtures (a full library).
 * Local stack only, or a deployment whose database E2E_MONGODB_URI names.
 */

let client: MongoClient | null = null

export async function db(): Promise<Db> {
  client ??= new MongoClient(E2E.mongoUri, { serverSelectionTimeoutMS: 15_000 })
  await client.connect()
  return client.db(E2E.db)
}

export type UserDoc = {
  _id: ObjectId
  email: string
  role?: "user" | "admin"
  credits?: { subscription: number; topup: number }
  plan?: string
}

export async function userByEmail(email: string): Promise<UserDoc | null> {
  return (await db())
    .collection<UserDoc>("users")
    .findOne({ email: email.toLowerCase() })
}

export async function credits(email: string): Promise<number> {
  const user = await userByEmail(email)
  return (user?.credits?.subscription ?? 0) + (user?.credits?.topup ?? 0)
}

/** Sets a user's credits directly (fixtures only; the app itself only moves them through the ledger). */
export async function setCredits(email: string, topup: number): Promise<void> {
  await (
    await db()
  )
    .collection<UserDoc>("users")
    .updateOne(
      { email: email.toLowerCase() },
      { $set: { "credits.topup": topup, "credits.subscription": 0 } }
    )
}

export type GenerationDoc = {
  _id: string
  userId: string
  status: string
  modelId: string
  surface: string
  cost?: number
  listCost?: number
  chargeWaived?: string
  prompt?: string
  error?: string
  outputs: { url: string; kind?: string }[]
  updatedAt: Date
  projectId?: string
  deletedAt?: Date
  isPublic?: boolean
  settings?: Record<string, unknown>
}

export async function generationsOf(email: string): Promise<GenerationDoc[]> {
  const user = await userByEmail(email)
  if (!user) return []
  return (await db())
    .collection<GenerationDoc>("generations")
    .find({ userId: user._id.toHexString() })
    .sort({ createdAt: -1 })
    .toArray()
}

export async function ledgerOf(
  email: string
): Promise<{ reason: string; delta: number; refId: string }[]> {
  const user = await userByEmail(email)
  if (!user) return []
  return (await db())
    .collection<{ reason: string; delta: number; refId: string }>(
      "credit_ledger"
    )
    .find({ userId: user._id.toHexString() })
    .sort({ createdAt: 1 })
    .toArray()
}

/** Polls `read` until `ok` holds (DB state, never a fixed sleep). */
export async function until<T>(
  read: () => Promise<T>,
  ok: (value: T) => boolean,
  { timeoutMs = 30_000, what = "the expected state" } = {}
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await read()
    if (ok(value)) return value
    if (Date.now() > deadline)
      throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(value)}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}
