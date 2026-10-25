import "server-only"

import { ObjectId, type ClientSession, type Filter, type WithId } from "mongodb"

import { getCollections } from "@/lib/db/collections"
import { getMongoClient } from "@/lib/db/mongo"
import {
  CREDIT_BUCKETS,
  LEDGER_REASONS,
  type CreditBucket,
  type CreditLedgerEntry,
  type LedgerReason,
} from "@/lib/db/schemas"

/**
 * The credit ledger core (brief §6, §7; decision 13.15). Every balance change
 * is one append-only `credit_ledger` entry plus the matching `$inc` on
 * `users.credits[bucket]`, written together in one MongoDB transaction.
 *
 * - Idempotent: the unique `{reason, refType, refId}` index means a repeated
 *   grant, debit or refund is a no-op that returns the entry already written.
 * - Never negative: a debit only applies while the bucket holds enough
 *   credits, otherwise it throws `INSUFFICIENT_CREDITS`.
 * - Only the server calls this; balances never travel in the session.
 *
 * Built on top (decision 13.28): split generation debits and their refunds
 * (lib/generations/credits.ts), subscription resets, admin adjustments and
 * the paginated history below; Stripe grants and clawbacks
 * (lib/billing/webhook.ts).
 */

export type LedgerErrorCode =
  | "INSUFFICIENT_CREDITS"
  | "USER_NOT_FOUND"
  | "INVALID_ENTRY"
  | "IDEMPOTENCY_CONFLICT"

export class LedgerError extends Error {
  readonly code: LedgerErrorCode
  constructor(code: LedgerErrorCode, message: string) {
    super(message)
    this.name = "LedgerError"
    this.code = code
  }
}

export type LedgerEntryInput = {
  /** The user's id (hex of users._id). */
  userId: string
  /** Credits added (> 0) or removed (< 0); never 0. */
  delta: number
  bucket: CreditBucket
  reason: LedgerReason
  /** What refId points at, e.g. "user", "generation", "stripe_invoice". */
  refType: string
  refId: string
  note?: string
  /** Top-up purchases: the PaymentIntent a refund will name. */
  stripePaymentIntentId?: string
  /** admin_adjust: who made the change. */
  adminId?: string
}

export type LedgerEntryRecord = WithId<CreditLedgerEntry>

export type LedgerResult = {
  entry: LedgerEntryRecord
  /** False when the entry already existed (an idempotent repeat). */
  created: boolean
}

export type CreditBalance = {
  subscription: number
  topup: number
  total: number
}

const DUPLICATE_KEY = 11000

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: unknown }).code === DUPLICATE_KEY
}

function validate(input: LedgerEntryInput): ObjectId {
  if (!ObjectId.isValid(input.userId) || !/^[0-9a-f]{24}$/i.test(input.userId))
    throw new LedgerError("INVALID_ENTRY", "Invalid user id.")
  if (!Number.isSafeInteger(input.delta) || input.delta === 0)
    throw new LedgerError("INVALID_ENTRY", "delta must be a non-zero integer.")
  if (!(CREDIT_BUCKETS as readonly string[]).includes(input.bucket))
    throw new LedgerError("INVALID_ENTRY", "Unknown credit bucket.")
  if (!(LEDGER_REASONS as readonly string[]).includes(input.reason))
    throw new LedgerError("INVALID_ENTRY", "Unknown ledger reason.")
  if (!input.refType || !input.refId)
    throw new LedgerError("INVALID_ENTRY", "refType and refId are required.")
  return new ObjectId(input.userId)
}

/** The existing entry for the idempotency triple, checked against `input`. */
function sameIntent(
  existing: LedgerEntryRecord,
  input: LedgerEntryInput
): LedgerEntryRecord {
  if (
    existing.userId !== input.userId ||
    existing.bucket !== input.bucket ||
    existing.delta !== input.delta
  ) {
    throw new LedgerError(
      "IDEMPOTENCY_CONFLICT",
      `A ${input.reason} entry for ${input.refType} ${input.refId} already exists with different values.`
    )
  }
  return existing
}

async function findEntry(
  input: LedgerEntryInput,
  session?: ClientSession
): Promise<LedgerEntryRecord | null> {
  const { creditLedger } = await getCollections()
  return creditLedger.findOne(
    { reason: input.reason, refType: input.refType, refId: input.refId },
    { session }
  )
}

/** The writes, inside the caller's (or our) transaction session. */
async function applyInSession(
  input: LedgerEntryInput,
  userObjectId: ObjectId,
  session: ClientSession
): Promise<LedgerResult> {
  const existing = await findEntry(input, session)
  if (existing) return { entry: sameIntent(existing, input), created: false }

  const { users, creditLedger } = await getCollections()
  const field = `credits.${input.bucket}` as const
  // The filter needs an initialised bucket holding at least the debit, so
  // the balance can never go below zero, even under concurrent debits.
  const updated = await users.findOneAndUpdate(
    { _id: userObjectId, [field]: { $gte: Math.max(0, -input.delta) } },
    { $inc: { [field]: input.delta } },
    { session, returnDocument: "after", projection: { credits: 1 } }
  )
  if (!updated) {
    const user = await users.findOne(
      { _id: userObjectId },
      { session, projection: { credits: 1 } }
    )
    if (!user) throw new LedgerError("USER_NOT_FOUND", "User not found.")
    if (typeof user.credits?.[input.bucket] !== "number")
      throw new LedgerError("USER_NOT_FOUND", "User has no credit balance.")
    throw new LedgerError("INSUFFICIENT_CREDITS", "Not enough credits.")
  }
  const balanceAfter = updated.credits[input.bucket]

  const doc: CreditLedgerEntry = {
    userId: input.userId,
    delta: input.delta,
    bucket: input.bucket,
    reason: input.reason,
    refType: input.refType,
    refId: input.refId,
    balanceAfter,
    ...(input.note ? { note: input.note } : {}),
    ...(input.stripePaymentIntentId
      ? { stripePaymentIntentId: input.stripePaymentIntentId }
      : {}),
    ...(input.adminId ? { adminId: input.adminId } : {}),
    createdAt: new Date(),
  }
  const { insertedId } = await creditLedger.insertOne(doc, { session })
  return { entry: { ...doc, _id: insertedId }, created: true }
}

/**
 * Appends one ledger entry and moves the user's bucket balance by `delta`,
 * atomically. A repeat of the same `{reason, refType, refId}` returns the
 * first entry with `created: false` and changes nothing.
 *
 * Pass `options.session` to join a transaction the caller already started
 * (the caller commits; a duplicate then aborts that transaction, so callers
 * that need idempotency inside their own transaction check first). Without
 * it, this runs its own transaction with retries.
 */
export async function applyLedgerEntry(
  input: LedgerEntryInput,
  options: { session?: ClientSession } = {}
): Promise<LedgerResult> {
  const userObjectId = validate(input)
  if (options.session)
    return applyInSession(input, userObjectId, options.session)

  const client = await getMongoClient()
  const session = client.startSession()
  try {
    let result: LedgerResult | undefined
    await session.withTransaction(
      async () => {
        result = await applyInSession(input, userObjectId, session)
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
      }
    )
    if (!result) throw new Error("Ledger transaction did not run.")
    return result
  } catch (error) {
    // A parallel request inserted the same entry first: answer with it.
    if (isDuplicateKey(error)) {
      const existing = await findEntry(input)
      if (existing)
        return { entry: sameIntent(existing, input), created: false }
    }
    throw error
  } finally {
    await session.endSession()
  }
}

/** The user's balances, or null when the user does not exist. */
export async function getBalance(
  userId: string
): Promise<CreditBalance | null> {
  if (!/^[0-9a-f]{24}$/i.test(userId)) return null
  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { credits: 1 } }
  )
  if (!user) return null
  const subscription = user.credits?.subscription ?? 0
  const topup = user.credits?.topup ?? 0
  return { subscription, topup, total: subscription + topup }
}

/**
 * Runs `body` in one MongoDB transaction (snapshot reads, majority writes,
 * retried on transient errors). Every multi-entry balance change goes
 * through here, so it applies completely or not at all.
 */
export async function withLedgerTransaction<T>(
  body: (session: ClientSession) => Promise<T>
): Promise<T> {
  const client = await getMongoClient()
  const session = client.startSession()
  try {
    let result: { value: T } | undefined
    await session.withTransaction(
      async () => {
        result = { value: await body(session) }
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
      }
    )
    if (!result) throw new Error("Ledger transaction did not run.")
    return result.value
  } finally {
    await session.endSession()
  }
}

export type BucketResetResult = {
  /** The change written (0 when the bucket already held the target). */
  delta: number
  /** False when this reference was already applied (an idempotent repeat). */
  applied: boolean
  balanceAfter: number
}

/**
 * Sets the subscription bucket to `target` (brief §7: subscription credits
 * are reset, not added to, on each paid invoice). The reset is one ledger
 * entry whose delta brings the bucket to the target, so it can be negative.
 * Idempotent per `{reason, refType, refId}` and per `users.subscriptionResetRef`
 * (a reset that changed nothing writes no entry). Joins `session` when given.
 */
export async function resetSubscriptionBucket(
  input: {
    userId: string
    target: number
    reason?: Extract<LedgerReason, "subscription_reset" | "subscription_grant">
    refType: string
    refId: string
    note?: string
  },
  options: { session?: ClientSession } = {}
): Promise<BucketResetResult> {
  if (!Number.isSafeInteger(input.target) || input.target < 0)
    throw new LedgerError(
      "INVALID_ENTRY",
      "target must be a whole number >= 0."
    )
  if (!/^[0-9a-f]{24}$/i.test(input.userId))
    throw new LedgerError("INVALID_ENTRY", "Invalid user id.")
  const reason = input.reason ?? "subscription_reset"
  const run = async (session: ClientSession): Promise<BucketResetResult> => {
    const { users, creditLedger } = await getCollections()
    const _id = new ObjectId(input.userId)
    const user = await users.findOne(
      { _id },
      { session, projection: { credits: 1, subscriptionResetRef: 1 } }
    )
    if (!user) throw new LedgerError("USER_NOT_FOUND", "User not found.")
    const current = user.credits?.subscription ?? 0
    const existing = await creditLedger.findOne(
      { reason, refType: input.refType, refId: input.refId },
      { session }
    )
    const ref = `${input.refType}:${input.refId}`
    if (existing || user.subscriptionResetRef === ref)
      return { delta: 0, applied: false, balanceAfter: current }
    const delta = input.target - current
    let balanceAfter = current
    if (delta !== 0) {
      const result = await applyLedgerEntry(
        {
          userId: input.userId,
          delta,
          bucket: "subscription",
          reason,
          refType: input.refType,
          refId: input.refId,
          ...(input.note ? { note: input.note } : {}),
        },
        { session }
      )
      balanceAfter = result.entry.balanceAfter
    }
    await users.updateOne(
      { _id },
      { $set: { subscriptionResetRef: ref } },
      { session }
    )
    return { delta, applied: true, balanceAfter }
  }
  if (options.session) return run(options.session)
  return withLedgerTransaction(run)
}

/**
 * The admin page's credit adjustment (brief §9 /admin): one `admin_adjust`
 * entry with a note, idempotent by the caller's `refId` (one per form
 * submission). A negative delta larger than the bucket is refused with
 * INSUFFICIENT_CREDITS; balances never go below zero.
 */
export async function adjustCredits(input: {
  userId: string
  delta: number
  bucket: CreditBucket
  note: string
  adminId: string
  refId: string
}): Promise<LedgerResult> {
  const note = input.note.trim()
  if (!note) throw new LedgerError("INVALID_ENTRY", "A note is required.")
  return applyLedgerEntry({
    userId: input.userId,
    delta: input.delta,
    bucket: input.bucket,
    reason: "admin_adjust",
    refType: "admin",
    refId: input.refId,
    note: note.slice(0, 500),
    adminId: input.adminId,
  })
}

export type LedgerPage = {
  entries: LedgerEntryRecord[]
  /** Pass back as `cursor` for the next, older page; null on the last one. */
  nextCursor: string | null
}

const LEDGER_PAGE_MAX = 100

/** The user's ledger, newest first, one page at a time (`createdAt.id` cursors). */
export async function listLedgerEntries(
  userId: string,
  options: { cursor?: string | null; limit?: number } = {}
): Promise<LedgerPage> {
  if (!/^[0-9a-f]{24}$/i.test(userId)) return { entries: [], nextCursor: null }
  const limit = Math.min(Math.max(1, options.limit ?? 25), LEDGER_PAGE_MAX)
  const filter: Filter<CreditLedgerEntry> = { userId }
  const match = options.cursor?.match(/^(\d{1,15})\.([0-9a-f]{24})$/)
  if (match) {
    const at = new Date(Number(match[1]))
    const id = new ObjectId(match[2])
    filter.$or = [
      { createdAt: { $lt: at } },
      { createdAt: at, _id: { $lt: id } },
    ]
  }
  const { creditLedger } = await getCollections()
  const docs = await creditLedger
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()
  const entries = docs.slice(0, limit)
  const last = entries.at(-1)
  return {
    entries,
    nextCursor:
      docs.length > limit && last
        ? `${last.createdAt.getTime()}.${last._id.toHexString()}`
        : null,
  }
}
