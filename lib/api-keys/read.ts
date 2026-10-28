import "server-only"

import { ObjectId, type ClientSession } from "mongodb"

import { getCollections, type Collections } from "@/lib/db/collections"
import type { ApiKeyDocument } from "@/lib/db/schemas"

import { hashApiKey, isApiKeyFormat } from "./keys"
import { monthStart } from "./rules"
import type { ApiKeyRecord } from "./types"

/**
 * API key reads (decision 13.73): the owner's list, the MCP endpoint's
 * lookup by hash, and a key's spend this month. Every read is scoped by the
 * caller's user id or by the key's hash; nothing returns a hash or a key.
 */

/** Generation statuses whose debit was refunded (failGeneration). */
const REFUNDED_STATUSES = ["failed", "nsfw", "canceled"] as const

/** lastUsedAt is written at most this often per key. */
const TOUCH_EVERY_MS = 60_000

/** The key the MCP endpoint acts as. */
export type AuthenticatedKey = {
  keyId: string
  userId: string
  monthlyCreditCap: number | null
}

/**
 * The active key behind a presented `afx_…` key, or null when it is
 * malformed, unknown or revoked. The lookup is by SHA-256 hash only.
 */
export async function findActiveKey(
  key: string
): Promise<AuthenticatedKey | null> {
  if (!isApiKeyFormat(key)) return null
  const { apiKeys } = await getCollections()
  const doc = await apiKeys.findOne(
    { hash: hashApiKey(key) },
    { projection: { userId: 1, monthlyCreditCap: 1, revokedAt: 1 } }
  )
  if (!doc || doc.revokedAt) return null
  // Customer accounts only: staff generate for free (13.28) and sign in with
  // 2FA, so a leaked staff key must never open free generations (13.73).
  if (!(await isCustomerAccount(doc.userId))) return null
  return {
    keyId: doc._id,
    userId: doc.userId,
    monthlyCreditCap: doc.monthlyCreditCap ?? null,
  }
}

/**
 * True for customer accounts (role "user"). Staff generate for free (13.28)
 * and sign in with 2FA, so they never get API keys (13.73).
 */
export async function isCustomerAccount(userId: string): Promise<boolean> {
  if (!ObjectId.isValid(userId)) return false
  const { users } = await getCollections()
  const owner = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { role: 1 } }
  )
  return owner?.role === "user"
}

/** Records that the key was used, at most once a minute (best effort). */
export async function touchLastUsed(
  keyId: string,
  now: Date = new Date()
): Promise<void> {
  const { apiKeys } = await getCollections()
  await apiKeys.updateOne(
    {
      _id: keyId,
      revokedAt: null,
      $or: [
        { lastUsedAt: null },
        { lastUsedAt: { $lt: new Date(now.getTime() - TOUCH_EVERY_MS) } },
      ],
    },
    { $set: { lastUsedAt: now } }
  )
}

/**
 * Credits the key's generations cost this calendar month (UTC): the `cost`
 * of each run it started (the debit; a settled token run's final charge),
 * leaving out runs that failed, were blocked or canceled, whose debit was
 * refunded. Deleted runs still count: their credits were spent. Pass the
 * submit transaction's session so the sum is exact while it holds the
 * user lock.
 */
export async function keySpentThisMonth(
  generations: Collections["generations"],
  userId: string,
  keyId: string,
  options: { now?: Date; session?: ClientSession } = {}
): Promise<number> {
  const since = monthStart(options.now ?? new Date())
  const [row] = await generations
    .aggregate<{ spent: number }>(
      [
        {
          $match: {
            userId,
            apiKeyId: keyId,
            createdAt: { $gte: since },
            status: { $nin: [...REFUNDED_STATUSES] },
          },
        },
        { $group: { _id: null, spent: { $sum: "$cost" } } },
      ],
      options.session ? { session: options.session } : {}
    )
    .toArray()
  return row?.spent ?? 0
}

/** Spend this month for several keys of one user, by key id. */
async function spendByKey(
  generations: Collections["generations"],
  userId: string,
  keyIds: string[],
  now: Date
): Promise<Map<string, number>> {
  if (keyIds.length === 0) return new Map()
  const rows = await generations
    .aggregate<{ _id: string; spent: number }>([
      {
        $match: {
          userId,
          apiKeyId: { $in: keyIds },
          createdAt: { $gte: monthStart(now) },
          status: { $nin: [...REFUNDED_STATUSES] },
        },
      },
      { $group: { _id: "$apiKeyId", spent: { $sum: "$cost" } } },
    ])
    .toArray()
  return new Map(rows.map((row) => [row._id, row.spent]))
}

export function toApiKeyRecord(
  doc: ApiKeyDocument,
  spentThisMonth: number
): ApiKeyRecord {
  return {
    id: doc._id,
    name: doc.name,
    prefix: doc.prefix,
    createdAt: doc.createdAt.toISOString(),
    lastUsedAt: doc.lastUsedAt ? doc.lastUsedAt.toISOString() : null,
    revokedAt: doc.revokedAt ? doc.revokedAt.toISOString() : null,
    monthlyCreditCap: doc.monthlyCreditCap ?? null,
    spentThisMonth,
  }
}

/** The user's keys, newest first: active ones, then revoked ones. */
export async function listOwnedApiKeys(
  userId: string,
  now: Date = new Date()
): Promise<ApiKeyRecord[]> {
  const { apiKeys, generations } = await getCollections()
  const docs = await apiKeys
    .find({ userId }, { projection: { hash: 0 } })
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray()
  const spent = await spendByKey(
    generations,
    userId,
    docs.map((doc) => doc._id),
    now
  )
  const records = docs.map((doc) =>
    toApiKeyRecord(doc as ApiKeyDocument, spent.get(doc._id) ?? 0)
  )
  return [
    ...records.filter((record) => !record.revokedAt),
    ...records.filter((record) => record.revokedAt),
  ]
}
