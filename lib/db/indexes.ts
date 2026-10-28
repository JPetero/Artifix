import type { Db, Document } from "mongodb"

import { COLLECTION_NAMES, type CollectionName } from "./names"

/**
 * Indexes from build brief §6, with explicit names so re-runs and future
 * migrations can find them. Pure data plus `ensureIndexes`, which
 * `scripts/db-init.ts` runs; nothing here reads env. Additions to the brief
 * are recorded in decisions 13.22.
 */

export type IndexSpec = {
  collection: CollectionName
  name: string
  key: Record<string, 1 | -1>
  unique?: boolean
  sparse?: boolean
  expireAfterSeconds?: number
}

export const INDEX_SPECS: readonly IndexSpec[] = [
  // generations
  {
    collection: COLLECTION_NAMES.generations,
    name: "user_recent",
    // The brief's {userId, createdAt} plus the history cursor's _id tie-break,
    // so a page is an index walk, not an in-memory sort.
    key: { userId: 1, createdAt: -1, _id: -1 },
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "hf_request_unique",
    key: { hfRequestId: 1 },
    unique: true,
    sparse: true,
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "status_updated",
    key: { status: 1, updatedAt: 1 },
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "public_recent",
    key: { isPublic: 1, publishedAt: -1 },
  },
  // Community feed pages (lib/community/read.ts): the brief's public index
  // plus the cursor's _id tie-break, and the same per surface for the
  // Images / Videos filter.
  {
    collection: COLLECTION_NAMES.generations,
    name: "public_feed",
    key: { isPublic: 1, publishedAt: -1, _id: -1 },
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "public_surface_feed",
    key: { isPublic: 1, surface: 1, publishedAt: -1, _id: -1 },
  },
  // The library's filtered pages (lib/library): a project view and the
  // Images / Videos / Audio tabs walk an index instead of the whole history.
  {
    collection: COLLECTION_NAMES.generations,
    name: "user_project_recent",
    key: { userId: 1, projectId: 1, createdAt: -1, _id: -1 },
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "user_surface_recent",
    key: { userId: 1, surface: 1, createdAt: -1, _id: -1 },
  },
  // The reconciler's retry queues (decisions 3.9, 8.8, 13.26): only
  // documents that carry the flag are indexed, the flag is unset once the
  // work is done, and each queue is walked by its next retry time.
  {
    collection: COLLECTION_NAMES.generations,
    name: "copy_queue",
    key: { copyPending: 1, nextCopyAt: 1 },
    sparse: true,
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "purge_queue",
    key: { purgePending: 1, nextPurgeAt: 1 },
    sparse: true,
  },
  // /admin/generations (lib/admin/reads.ts): every user's runs newest first,
  // unfiltered or by status or model, with the cursor's _id tie-break; the
  // overview's "today" counts walk admin_recent by createdAt.
  {
    collection: COLLECTION_NAMES.generations,
    name: "admin_recent",
    key: { createdAt: -1, _id: -1 },
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "admin_status_recent",
    key: { status: 1, createdAt: -1, _id: -1 },
  },
  {
    collection: COLLECTION_NAMES.generations,
    name: "admin_model_recent",
    key: { modelId: 1, createdAt: -1, _id: -1 },
  },
  // projects, uploads
  {
    collection: COLLECTION_NAMES.projects,
    name: "user_updated",
    key: { userId: 1, updatedAt: -1 },
  },
  {
    collection: COLLECTION_NAMES.uploads,
    name: "user_recent",
    key: { userId: 1, createdAt: -1 },
  },
  // A ticket's pending row expires; complete rows have no expiresAt.
  {
    collection: COLLECTION_NAMES.uploads,
    name: "pending_ttl",
    key: { expiresAt: 1 },
    expireAfterSeconds: 0,
  },
  // credit_ledger: the unique triple makes every grant, debit and refund idempotent
  {
    collection: COLLECTION_NAMES.creditLedger,
    name: "reason_ref_unique",
    key: { reason: 1, refType: 1, refId: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.creditLedger,
    name: "user_recent",
    key: { userId: 1, createdAt: -1 },
  },
  // A refund finds the top-up its transaction paid for (decision 13.39).
  {
    collection: COLLECTION_NAMES.creditLedger,
    name: "payment",
    key: { paymentId: 1 },
    sparse: true,
  },
  // hf_webhook_events: one row per request and status
  {
    collection: COLLECTION_NAMES.hfWebhookEvents,
    name: "request_status_unique",
    key: { requestId: 1, status: 1 },
    unique: true,
  },
  // presets, model_pricing
  {
    collection: COLLECTION_NAMES.presets,
    name: "slug_unique",
    key: { slug: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.modelPricing,
    name: "model_unique",
    key: { modelId: 1 },
    unique: true,
  },
  // session_two_factor: gone with the session it belongs to (decision 13.37).
  {
    collection: COLLECTION_NAMES.sessionTwoFactor,
    name: "purge_ttl",
    key: { purgeAt: 1 },
    expireAfterSeconds: 0,
  },
  {
    collection: COLLECTION_NAMES.sessionTwoFactor,
    name: "user_sessions",
    key: { userId: 1 },
  },
  // rate_limits: documents expire at `expiresAt`
  {
    collection: COLLECTION_NAMES.rateLimits,
    name: "expires_ttl",
    key: { expiresAt: 1 },
    expireAfterSeconds: 0,
  },
  // One document per key and window: the window start is part of the key.
  {
    collection: COLLECTION_NAMES.rateLimits,
    name: "key_unique",
    key: { key: 1 },
    unique: true,
  },
  // reports
  {
    collection: COLLECTION_NAMES.reports,
    name: "generation",
    key: { generationId: 1 },
  },
  // One open report per reporter and generation (lib/community/publish.ts
  // upserts on this pair), and the admin queue's open reports, newest first.
  {
    collection: COLLECTION_NAMES.reports,
    name: "generation_reporter",
    key: { generationId: 1, reporterId: 1 },
  },
  {
    collection: COLLECTION_NAMES.reports,
    name: "open_recent",
    key: { resolvedAt: 1, createdAt: -1 },
  },
  // presets: the gallery's active list in admin order
  {
    collection: COLLECTION_NAMES.presets,
    name: "active_order",
    key: { active: 1, order: 1, slug: 1 },
  },
  // users and the Auth.js adapter's collections. @auth/mongodb-adapter creates
  // no indexes, and every database-session auth() looks up a session token.
  {
    collection: COLLECTION_NAMES.users,
    name: "paddle_customer_unique",
    key: { paddleCustomerId: 1 },
    unique: true,
    sparse: true,
  },
  {
    collection: COLLECTION_NAMES.users,
    name: "email_unique",
    key: { email: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.accounts,
    name: "provider_account_unique",
    key: { provider: 1, providerAccountId: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.sessions,
    name: "session_token_unique",
    key: { sessionToken: 1 },
    unique: true,
  },
  // Expired sessions and unused magic-link tokens are removed by MongoDB
  // (the adapter stores `expires` as a Date); Auth.js never deletes them.
  {
    collection: COLLECTION_NAMES.sessions,
    name: "expires_ttl",
    key: { expires: 1 },
    expireAfterSeconds: 0,
  },
  {
    collection: COLLECTION_NAMES.verificationTokens,
    name: "identifier_token_unique",
    key: { identifier: 1, token: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.verificationTokens,
    name: "expires_ttl",
    key: { expires: 1 },
    expireAfterSeconds: 0,
  },
  // Affiliates and payouts (decision 13.30). Codes are stored upper-case,
  // so the unique index makes them unique case-insensitively.
  {
    collection: COLLECTION_NAMES.affiliateCodes,
    name: "code_unique",
    key: { code: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.affiliateCodes,
    name: "affiliate_codes",
    key: { affiliateUserId: 1, createdAt: -1 },
  },
  // One referral per customer, for life.
  {
    collection: COLLECTION_NAMES.affiliateReferrals,
    name: "customer_unique",
    key: { customerUserId: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.affiliateReferrals,
    name: "affiliate_recent",
    key: { affiliateUserId: 1, firstPaidAt: -1 },
  },
  {
    collection: COLLECTION_NAMES.affiliateReferrals,
    name: "code_recent",
    key: { code: 1, firstPaidAt: -1 },
  },
  // The commission ledger is idempotent on its source.
  {
    collection: COLLECTION_NAMES.affiliateEarnings,
    name: "source_unique",
    key: { source: 1, sourceId: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.affiliateEarnings,
    name: "affiliate_recent",
    key: { affiliateUserId: 1, createdAt: -1 },
  },
  {
    collection: COLLECTION_NAMES.affiliateEarnings,
    name: "release_queue",
    key: { status: 1, availableAt: 1 },
  },
  {
    collection: COLLECTION_NAMES.affiliateEarnings,
    name: "payment",
    key: { paymentSourceId: 1 },
    sparse: true,
  },
  {
    collection: COLLECTION_NAMES.billingPayments,
    name: "source_unique",
    key: { source: 1, sourceId: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.billingPayments,
    name: "paid_at",
    key: { paidAt: -1 },
  },
  // One method of each kind per user.
  {
    collection: COLLECTION_NAMES.payoutMethods,
    name: "user_method_unique",
    key: { userId: 1, method: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.payoutRequests,
    name: "user_recent",
    key: { userId: 1, requestedAt: -1 },
  },
  {
    collection: COLLECTION_NAMES.payoutRequests,
    name: "status_queue",
    key: { status: 1, updatedAt: 1 },
  },
  // Link pages (decision 13.64): a slug is one page across all users (stored
  // lower-case), the editor lists a user's pages, and /admin/link-pages
  // walks every page newest first.
  {
    collection: COLLECTION_NAMES.linkPages,
    name: "slug_unique",
    key: { slug: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.linkPages,
    name: "user_updated",
    key: { userId: 1, updatedAt: -1 },
  },
  {
    collection: COLLECTION_NAMES.linkPages,
    name: "admin_recent",
    key: { createdAt: -1, _id: -1 },
  },
  // Personal API keys (decision 13.73): the MCP endpoint finds a key by the
  // SHA-256 of the presented key (one key per hash), and the API keys page
  // lists a user's keys newest first.
  {
    collection: COLLECTION_NAMES.apiKeys,
    name: "hash_unique",
    key: { hash: 1 },
    unique: true,
  },
  {
    collection: COLLECTION_NAMES.apiKeys,
    name: "user_recent",
    key: { userId: 1, createdAt: -1 },
  },
  // The Cast library (decision 13.78): a user's members by kind, newest edit
  // first.
  {
    collection: COLLECTION_NAMES.castMembers,
    name: "user_kind_updated",
    key: { userId: 1, kind: 1, updatedAt: -1 },
  },
  // Video Studio films (decision 13.79): a user's films, newest edit first.
  {
    collection: COLLECTION_NAMES.films,
    name: "user_updated",
    key: { userId: 1, updatedAt: -1 },
  },
]

/** Thrown when an index with our name or key exists with different options. */
export class IndexConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "IndexConflictError"
  }
}

const NAMESPACE_EXISTS = 48

function sameKey(a: Document, b: Record<string, 1 | -1>): boolean {
  const left = Object.entries(a)
  const right = Object.entries(b)
  return (
    left.length === right.length &&
    left.every(([field, dir], n) => {
      const [otherField, otherDir] = right[n] ?? []
      return field === otherField && Number(dir) === otherDir
    })
  )
}

function sameOptions(existing: Document, spec: IndexSpec): boolean {
  return (
    Boolean(existing.unique) === Boolean(spec.unique) &&
    Boolean(existing.sparse) === Boolean(spec.sparse) &&
    existing.expireAfterSeconds === spec.expireAfterSeconds
  )
}

function label(spec: IndexSpec) {
  return `${spec.collection}.${spec.name}`
}

async function ensureCollections(db: Db): Promise<void> {
  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      (info) => info.name
    )
  )
  for (const name of Object.values(COLLECTION_NAMES)) {
    if (existing.has(name)) continue
    try {
      await db.createCollection(name)
    } catch (error) {
      // Another process created it first; that is fine.
      const code = (error as { code?: unknown }).code
      if (code !== NAMESPACE_EXISTS) throw error
    }
  }
}

/**
 * Creates every missing collection and index. Idempotent: an index that
 * already exists by name, or with the same key and options under another
 * name, is reported as existing. A same-name or same-key index with different
 * options throws IndexConflictError instead of being dropped.
 */
export async function ensureIndexes(
  db: Db
): Promise<{ created: string[]; existing: string[] }> {
  await ensureCollections(db)
  const created: string[] = []
  const existing: string[] = []

  for (const spec of INDEX_SPECS) {
    const collection = db.collection(spec.collection)
    const current = await collection.listIndexes().toArray()
    const byName = current.find((index) => index.name === spec.name)
    const byKey = current.find((index) => sameKey(index.key, spec.key))
    const match = byName ?? byKey

    if (match) {
      if (!sameKey(match.key, spec.key) || !sameOptions(match, spec)) {
        throw new IndexConflictError(
          `Index ${label(spec)} conflicts with existing index "${String(match.name)}" on ${spec.collection}. Drop or rename it, then run db:init again.`
        )
      }
      existing.push(label(spec))
      continue
    }

    await collection.createIndex(spec.key, {
      name: spec.name,
      ...(spec.unique ? { unique: true } : {}),
      ...(spec.sparse ? { sparse: true } : {}),
      ...(spec.expireAfterSeconds !== undefined
        ? { expireAfterSeconds: spec.expireAfterSeconds }
        : {}),
    })
    created.push(label(spec))
  }

  return { created, existing }
}
