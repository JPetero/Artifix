"use server"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { uuidV4, type ApiKeyDocument } from "@/lib/db/schemas"
import {
  API_KEY_RATE_LIMITS,
  consumeRateLimit,
  type RateLimitRule,
} from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import {
  isDuplicateKeyError,
  libraryCollections,
  runAction,
} from "@/lib/studio/server-db"

import { generateApiKey } from "./keys"
import { keySpentThisMonth, listOwnedApiKeys, toApiKeyRecord, isCustomerAccount } from "./read"
import { MAX_ACTIVE_KEYS, validateKeyName, validateMonthlyCap } from "./rules"
import type { ApiKeyRecord, CreatedApiKey } from "./types"

/**
 * API key server actions (decision 13.73). Every action resolves the session
 * user itself and scopes each query by `userId`: another user's key answers
 * "not found", never "forbidden" (brief §5, §10). The full key leaves the
 * server once, in createApiKey's answer; only its hash is stored, and it is
 * never logged.
 */

const SIGN_IN = "Sign in to manage your API keys."
const NOT_FOUND = "API key not found."
const LABEL = "api-keys"

/** The user's keys: active ones first, newest first. */
export async function listApiKeys(): Promise<ActionResult<ApiKeyRecord[]>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    await libraryCollections()
    return listOwnedApiKeys(userId)
  })
}

/**
 * Creates a key ({ name, monthlyCreditCap? }). Up to MAX_ACTIVE_KEYS active
 * keys per account; rate-limited per user. Answers with the full key, which
 * is never shown again.
 */
export async function createApiKey(
  data: unknown
): Promise<ActionResult<CreatedApiKey>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    if (!(await isCustomerAccount(userId)))
      throw new UserError(
        "API keys are for customer accounts. Staff accounts generate for free and must sign in with two-factor, so they cannot have keys."
      )
    const record = isRecord(data) ? data : {}
    const name = validateKeyName(record.name)
    if (!name.ok) throw new UserError(name.error)
    const cap = validateMonthlyCap(record.monthlyCreditCap)
    if (!cap.ok) throw new UserError(cap.error)
    await limit(
      API_KEY_RATE_LIMITS.keyCreate,
      userId,
      "You made several keys in a short time. Try again in an hour."
    )
    const { apiKeys } = await libraryCollections()
    const active = await apiKeys.countDocuments(
      { userId, revokedAt: null },
      { limit: MAX_ACTIVE_KEYS }
    )
    if (active >= MAX_ACTIVE_KEYS)
      throw new UserError(
        `You can keep up to ${MAX_ACTIVE_KEYS} active keys. Revoke one first.`
      )
    const now = new Date()
    for (let attempt = 0; attempt < 3; attempt++) {
      const fresh = generateApiKey()
      const doc: ApiKeyDocument = {
        _id: crypto.randomUUID(),
        userId,
        name: name.value,
        prefix: fresh.prefix,
        hash: fresh.hash,
        monthlyCreditCap: cap.value,
        createdAt: now,
        lastUsedAt: null,
        revokedAt: null,
      }
      try {
        await apiKeys.insertOne(doc)
      } catch (caught) {
        // A hash collision on 256 random bits: draw again.
        if (isDuplicateKeyError(caught)) continue
        throw caught
      }
      return { record: toApiKeyRecord(doc, 0), key: fresh.key }
    }
    throw new Error("Could not create a unique API key")
  })
}

/** Revokes a key ({ id }). It stops working at once and stays listed. */
export async function revokeApiKey(
  data: unknown
): Promise<ActionResult<ApiKeyRecord>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const id = keyId(data)
    await limit(
      API_KEY_RATE_LIMITS.keyWrite,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const { apiKeys, generations } = await libraryCollections()
    const now = new Date()
    const updated = await apiKeys.findOneAndUpdate(
      { _id: id, userId },
      [{ $set: { revokedAt: { $ifNull: ["$revokedAt", now] } } }],
      { returnDocument: "after", projection: { hash: 0 } }
    )
    if (!updated) throw new UserError(NOT_FOUND)
    const spent = await keySpentThisMonth(generations, userId, id, { now })
    return toApiKeyRecord(updated as ApiKeyDocument, spent)
  })
}

/**
 * Sets or clears a key's monthly credit cap ({ id, monthlyCreditCap }:
 * a whole number of credits, or null for no cap). A revoked key is refused.
 */
export async function setApiKeyCap(
  data: unknown
): Promise<ActionResult<ApiKeyRecord>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const id = keyId(data)
    const record = isRecord(data) ? data : {}
    const cap = validateMonthlyCap(record.monthlyCreditCap)
    if (!cap.ok) throw new UserError(cap.error)
    await limit(
      API_KEY_RATE_LIMITS.keyWrite,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const { apiKeys, generations } = await libraryCollections()
    const updated = await apiKeys.findOneAndUpdate(
      { _id: id, userId, revokedAt: null },
      { $set: { monthlyCreditCap: cap.value } },
      { returnDocument: "after", projection: { hash: 0 } }
    )
    if (!updated) {
      const exists = await apiKeys.countDocuments(
        { _id: id, userId },
        { limit: 1 }
      )
      throw new UserError(
        exists ? "This key is revoked. Create a new one." : NOT_FOUND
      )
    }
    const spent = await keySpentThisMonth(generations, userId, id)
    return toApiKeyRecord(updated as ApiKeyDocument, spent)
  })
}

async function signedIn(): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(SIGN_IN)
  return userId
}

function keyId(data: unknown): string {
  const parsed = uuidV4.safeParse(isRecord(data) ? data.id : undefined)
  if (!parsed.success) throw new UserError(NOT_FOUND)
  return parsed.data
}

async function limit(
  rule: RateLimitRule,
  userId: string,
  message: string
): Promise<void> {
  if (!(await consumeRateLimit(rule, userId)).allowed)
    throw new UserError(message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
