import "server-only"

import { randomUUID } from "node:crypto"

import { ObjectId, type ClientSession } from "mongodb"
import { z } from "zod"

import { ROLE_KIND } from "@/generation/catalog/media-inputs"
import { isProviderId, platformOf } from "@/generation/catalog/platforms"
import type { GenerationPlane, MediaItem } from "@/generation/catalog/types"
import { resolvePlane, type ResolvedPlane } from "@/generation/to-platform"
import { keySpentThisMonth } from "@/lib/api-keys/read"
import {
  API_KEY_CAP_CODE,
  capReachedMessage,
  checkMonthlyCap,
} from "@/lib/api-keys/rules"
import { BILLING_ERROR_CODES, BILLING_MESSAGES } from "@/lib/billing/errors"
import { getBalance, LedgerError } from "@/lib/billing/ledger"
import { getCollections } from "@/lib/db/collections"
import {
  generationSchema,
  MEDIA_KINDS,
  MEDIA_ROLES,
  uuidV4,
  type GenerationDocument,
  type GenerationMedia,
} from "@/lib/db/schemas"
import { getEnv } from "@/lib/env"
import { priceForSubmission } from "@/lib/generations/pricing"
import { higgsfield, type HiggsfieldClient } from "@/lib/higgsfield/client"
import {
  alertOperator,
  HiggsfieldError,
  isDefiniteRejection,
  isIdempotencyMismatch,
  isRateLimited,
  userMessage,
} from "@/lib/higgsfield/errors"
import {
  ensureFetchableInput,
  needsPlatformHosting,
} from "@/lib/higgsfield/inputs"
import type { HfSubmitReceipt } from "@/lib/higgsfield/types"
import { webhookUrlFor } from "@/lib/higgsfield/webhook"
import { requireMatureAllowed } from "@/lib/mature/status"
import { getActivePreset } from "@/lib/presets/read"
import { isProviderConfigured } from "@/lib/providers/config"
import { consumeRateLimit, USER_RATE_LIMITS } from "@/lib/rate-limit"
import { UserError } from "@/lib/studio/action-result"

import {
  GLOBAL_QUEUE_FACTOR,
  IN_FLIGHT_STATUSES,
  SUBMIT_DEADLINE_MS,
} from "./config"
import { debitGeneration } from "./credits"
import { runAfterResponse } from "./defer"
import { concurrencyLimit } from "./limits"
import { requireOwnedMedia } from "./media"
import { GENERATION_MESSAGES, withRefundNote } from "./messages"
import { guardEstimate } from "./price-guard"
import {
  isProviderRun,
  startProviderRun,
  type ProviderRunDeps,
} from "./provider-run"
import { failGeneration, recordAccepted, withTransaction } from "./transitions"

/**
 * submitGeneration (brief §7 Submit; decisions 3.3, 3.4, 3.15, 13.4):
 *
 * 1. session user → catalog validation (resolvePlane; the path comes from
 *    the catalog) → owned media only (8.3) → project → relaxed moderation
 *    only for mature-enabled users (decision 13.31) → per-user rate limit
 *    → price (`priceForSubmission`: priceFor over model_pricing, decision
 *    13.13; never the client's number) → refused with PRICE_CHANGED when it
 *    exceeds the price the browser showed (`expectedCost`), and with
 *    INSUFFICIENT_CREDITS when the balance cannot cover it, before anything
 *    reaches Higgsfield → the `/estimate` guard on the exact body.
 * 2. One transaction: lock the user document (so one user's submits run one
 *    after another), check the plan's concurrency cap and the account-wide
 *    soft cap, insert the generation as `pending_submit`, and debit the
 *    price on the ledger (subscription credits first, split across both
 *    buckets when needed; lib/generations/credits.ts).
 * 3. POST to Higgsfield with Idempotency-Key = generation id and
 *    `hf_webhook = webhookUrlFor(id)` when webhooks are on. The exact
 *    serialized body, webhook URL and Hf-Expires-After are persisted first,
 *    so the reconciler's resubmits are byte-identical.
 * 4. Accepted: `queued` with the request id. Definitely refused (a 4xx
 *    while every earlier attempt was clean, a 429 past the retry budget
 *    included): `failed` and refunded, with a plain message. Unclear
 *    (timeouts, 5xx after retries, and any refusal after an unclear
 *    attempt, decision 13.26): the run stays `pending_submit`, the browser
 *    tracks it by generation id, and the reconciler resubmits it with the
 *    same key.
 */

const MAX_PROMPT = 10_000
const RECORD_ATTEMPTS = 3

const mediaItemSchema = z.object({
  id: z.string().max(2048),
  url: z.string().max(2048),
  role: z.enum(MEDIA_ROLES),
  kind: z.enum(MEDIA_KINDS).optional(),
  name: z.string().max(500).optional(),
})

const planeSchema = z.object({
  model: z.string().min(1).max(200),
  inputMode: z.string().max(100).optional(),
  prompt: z.object({ text: z.string().max(MAX_PROMPT) }),
  media: z.partialRecord(z.enum(MEDIA_ROLES), z.array(mediaItemSchema).max(50)),
  settings: z.record(z.string(), z.unknown()),
})

const submitOptionsSchema = z
  .object({
    projectId: uuidV4.optional(),
    /** The price the browser showed; a higher server price is refused (PRICE_CHANGED). */
    expectedCost: z.int().nonnegative().optional(),
    /** The effect the panel came from; kept only when it matches the model. */
    presetId: z.string().max(80).optional(),
  })
  .optional()

/** What the browser gets back: enough to show and track the run. */
export type SubmittedGeneration = {
  /** Our generation id (RunRecord.id), also the Idempotency-Key. */
  generationId: string
  /** Higgsfield's request id; empty while the outcome is unclear. */
  requestId: string
  status: "pending_submit" | "queued"
  createdAt: number
}

export type SubmitDeps = {
  client?: HiggsfieldClient
  /** Direct-provider runs (tests inject the adapter and storage). */
  provider?: ProviderRunDeps
  /** Tests: await the provider call instead of running it after the response. */
  awaitProvider?: boolean
}

/**
 * Where a submit came from, set by server code only (never by the browser):
 * a run started through the MCP endpoint carries its personal API key
 * (decision 13.73). The key's id is stored on the generation, and a key
 * with a monthly credit cap refuses a run whose price would exceed what is
 * left of the cap this month (checked again inside the submit transaction,
 * under the user lock, so parallel runs cannot overshoot it).
 */
export type SubmitVia = {
  apiKey?: { id: string; monthlyCreditCap: number | null }
}

export async function submitForUser(
  userId: string,
  plane: unknown,
  options: unknown,
  deps: SubmitDeps = {},
  via: SubmitVia = {}
): Promise<SubmittedGeneration> {
  const input = planeSchema.safeParse(plane)
  const opts = submitOptionsSchema.safeParse(options)
  if (!input.success || !opts.success)
    throw new UserError(GENERATION_MESSAGES.invalid)
  const projectId = opts.data?.projectId

  // The catalog's validation messages ("Invalid duration", missing frames)
  // are for the user. resolvePlane routes, validates strictly and keeps only
  // the settings the chosen workflow applies; those are what we store.
  let resolved: ResolvedPlane
  try {
    resolved = resolvePlane(input.data)
  } catch (caught) {
    throw new UserError(
      caught instanceof Error ? caught.message : GENERATION_MESSAGES.invalid
    )
  }
  const { model, request } = resolved
  const parsed: GenerationPlane = { ...input.data, settings: resolved.settings }
  // Direct providers (decision 13.33): the same checks, price, debit and
  // refund rules; only the call differs. An unconfigured provider's models
  // are hidden, and a crafted submit for one is refused here.
  const platform = platformOf(model)
  const provider = isProviderId(platform) ? platform : null
  if (provider && !isProviderConfigured(provider))
    throw new UserError(GENERATION_MESSAGES.unavailable)

  const { generations, projects, uploads, users } = await getCollections()
  const media: GenerationMedia[] = Object.values(parsed.media).flatMap(
    (items) =>
      (items ?? []).map((item) => ({
        role: item.role,
        kind: item.kind ?? ROLE_KIND[item.role],
        url: item.url,
      }))
  )
  await requireOwnedMedia(
    { generations, uploads },
    userId,
    media.map((item) => item.url)
  )
  if (
    projectId &&
    (await projects.countDocuments(
      { _id: projectId, userId },
      { limit: 1 }
    )) === 0
  )
    throw new UserError("Project not found.")
  const presetId = await validPresetId(opts.data?.presetId, model.id)
  // Relaxed moderation (Marketing Studio Image `moderation: "low"`) only
  // for eligible, opted-in users (decision 13.31): a crafted request from
  // anyone else is refused before anything is charged or sent.
  await requireMatureAllowed(userId, model.id, resolved.settings)

  // Counted only for submits that would reach Higgsfield (decision 8.6).
  const limit = await consumeRateLimit(USER_RATE_LIMITS.submit, userId)
  if (!limit.allowed) throw new UserError(GENERATION_MESSAGES.tooFast)

  if (!ObjectId.isValid(userId))
    throw new UserError(GENERATION_MESSAGES.accountMissing)
  const account = await users.findOne(
    { _id: new ObjectId(userId) },
    { projection: { role: 1 } }
  )
  if (!account) throw new UserError(GENERATION_MESSAGES.accountMissing)
  // Admins generate without credits (decision 13.28): the run is still
  // priced, and the price is recorded as its list cost.
  const waived = account.role === "admin"

  const price = await priceForSubmission({
    userId,
    model,
    settings: resolved.settings,
    media,
    request,
    workflowId: resolved.workflow.id,
    prompt: parsed.prompt.text.trim(),
  })
  const listCost = price.credits
  if (!Number.isSafeInteger(listCost) || listCost < 0)
    throw new Error("priceForSubmission returned an invalid price")
  const cost = waived ? 0 : listCost
  // Never charge more than the price shown (decision 13.13).
  const expectedCost = opts.data?.expectedCost
  if (!waived && expectedCost !== undefined && cost > expectedCost)
    throw new UserError(BILLING_MESSAGES.priceChanged, {
      code: BILLING_ERROR_CODES.PRICE_CHANGED,
      details: { cost },
    })
  // Fail fast, before Higgsfield sees anything; the transaction re-checks.
  if (cost > 0) await requireCredits(userId, cost)
  const apiKey = via.apiKey
  if (apiKey) await requireWithinKeyCap(generations, userId, apiKey, cost)

  let client: HiggsfieldClient | null = null
  if (!provider)
    try {
      client = deps.client ?? higgsfield()
    } catch (caught) {
      console.error("[generation] platform key is not configured", {
        name: caught instanceof Error ? caught.name : typeof caught,
      })
      throw new UserError(GENERATION_MESSAGES.unavailable)
    }

  // A provider body keeps our own reference URLs: its adapter inlines them
  // at call time, so nothing is re-hosted and no estimate call exists.
  const body = client
    ? JSON.stringify((await hostedRequest(parsed, request, client)).body)
    : JSON.stringify(request.body)
  if (client)
    await guardEstimate({
      client,
      modelId: model.id,
      path: request.path,
      body,
      cost,
      ...(price.hfUsd !== undefined ? { hfUsd: price.hfUsd } : {}),
    })
  const now = new Date()
  const generationId = randomUUID()
  const webhookUrl = client ? webhookUrlFor(generationId) : undefined
  const expiresAfter = client ? getEnv().HF_EXPIRES_AFTER_SECONDS : undefined
  const candidate = generationSchema.safeParse({
    _id: generationId,
    userId,
    ...(projectId ? { projectId } : {}),
    surface: model.surface,
    modelId: model.id,
    modelPath: request.path,
    ...(provider ? { platform: provider } : {}),
    prompt: parsed.prompt.text,
    settings: parsed.settings,
    media,
    status: "pending_submit",
    cost,
    listCost,
    ...(price.usd !== undefined ? { listUsd: price.usd } : {}),
    ...(waived ? { chargeWaived: "admin" } : {}),
    // A token reserve (decision 13.36): settled from the usage on completion.
    ...(price.reserve
      ? { reservedCredits: listCost, tokenReserve: price.reserve }
      : {}),
    ...(presetId ? { presetId } : {}),
    ...(apiKey ? { apiKeyId: apiKey.id } : {}),
    outputs: [],
    isPublic: false,
    submission: {
      body,
      ...(webhookUrl ? { webhookUrl } : {}),
      ...(expiresAfter ? { expiresAfter } : {}),
      attempts: 1,
      lastAttemptAt: now,
    },
    createdAt: now,
    updatedAt: now,
  })
  if (!candidate.success) throw new UserError(GENERATION_MESSAGES.invalid)
  const doc = candidate.data

  const userObjectId = new ObjectId(userId)
  const globalCap = getEnv().HF_MAX_CONCURRENCY * GLOBAL_QUEUE_FACTOR
  try {
    await withTransaction(async (session) => {
      // Writing the user document makes concurrent submits of one user
      // conflict, so the count below is exact (the loser retries).
      const lock = await users.findOneAndUpdate(
        { _id: userObjectId },
        { $set: { lastSubmitAt: now } },
        { session, projection: { plan: 1, role: 1 }, returnDocument: "after" }
      )
      if (!lock) throw new UserError(GENERATION_MESSAGES.accountMissing)
      // The role changed since the price was set: price again.
      if ((lock.role === "admin") !== waived)
        throw new UserError(GENERATION_MESSAGES.invalid)
      const cap = concurrencyLimit({
        plan: waived ? "ultra" : lock.plan,
        surface: model.surface,
      })
      const running = await generations.countDocuments(
        {
          userId,
          surface: model.surface,
          status: { $in: [...IN_FLIGHT_STATUSES] },
        },
        { session }
      )
      if (running >= cap)
        throw new UserError(GENERATION_MESSAGES.tooMany(cap, model.surface))
      const inFlight = await generations.countDocuments(
        { status: { $in: [...IN_FLIGHT_STATUSES] } },
        { session }
      )
      if (inFlight >= globalCap) throw new UserError(GENERATION_MESSAGES.busy)
      if (apiKey)
        await requireWithinKeyCap(generations, userId, apiKey, cost, session)
      await generations.insertOne(doc, { session })
      await debitGeneration(session, userId, doc._id, cost)
    })
  } catch (caught) {
    if (caught instanceof LedgerError && caught.code === "INSUFFICIENT_CREDITS")
      throw await insufficientCredits(userId, cost)
    throw caught
  }

  const created = { generationId: doc._id, createdAt: now.getTime() }
  if (!client) {
    // The provider call runs after the response, so Generate and Cancel
    // never queue behind it (decision 13.5); the browser tracks the run.
    const run = () => startProviderRun(doc._id, deps.provider)
    if (deps.awaitProvider) await run()
    else runAfterResponse("generation", run)
    return { ...created, requestId: "", status: "queued" }
  }
  try {
    const receipt = await client.submit(doc.modelPath, body, {
      idempotencyKey: doc._id,
      ...(webhookUrl ? { webhookUrl } : {}),
      ...(expiresAfter ? { expiresAfter } : {}),
      deadlineMs: SUBMIT_DEADLINE_MS,
    })
    if (!(await accept(doc._id, receipt, client)))
      return { ...created, requestId: "", status: "pending_submit" }
    return { ...created, requestId: receipt.requestId, status: "queued" }
  } catch (caught) {
    if (isDefiniteRejection(caught)) {
      alertOperator(caught, { generationId: doc._id, path: doc.modelPath })
      const message = userMessage(caught)
      await failGeneration(doc, "failed", message)
      throw new UserError(withRefundNote(message, cost))
    }
    alertOperator(caught, { generationId: doc._id, path: doc.modelPath })
    await holdForRetryAfter(doc._id, caught)
    console.error("[generation] submit outcome unclear", {
      generationId: doc._id,
      path: doc.modelPath,
      status: caught instanceof HiggsfieldError ? caught.status : "error",
      kind: caught instanceof HiggsfieldError ? caught.kind : "unknown",
    })
    return { ...created, requestId: "", status: "pending_submit" }
  }
}

/**
 * The effect a run was made with, when it is an active effect for this
 * model; anything else (unknown, inactive, another model's) is ignored, not
 * refused: the run itself is valid without it.
 */
async function validPresetId(
  slug: string | undefined,
  modelId: string
): Promise<string | undefined> {
  if (!slug) return undefined
  const preset = await getActivePreset(slug)
  return preset?.modelId === modelId ? preset.slug : undefined
}

/** INSUFFICIENT_CREDITS with the numbers the upgrade modal shows. */
async function insufficientCredits(
  userId: string,
  cost: number
): Promise<UserError> {
  const balance = (await getBalance(userId).catch(() => null))?.total ?? 0
  return new UserError(GENERATION_MESSAGES.insufficient, {
    code: BILLING_ERROR_CODES.INSUFFICIENT_CREDITS,
    details: { cost, balance, needed: Math.max(0, cost - balance) },
  })
}

/**
 * Refuses a run that would take an API key past its monthly credit cap
 * (decision 13.73). No cap, or a free run: nothing to check.
 */
async function requireWithinKeyCap(
  generations: Awaited<ReturnType<typeof getCollections>>["generations"],
  userId: string,
  apiKey: NonNullable<SubmitVia["apiKey"]>,
  cost: number,
  session?: ClientSession
): Promise<void> {
  const cap = apiKey.monthlyCreditCap
  if (cap === null || cost <= 0) return
  const spent = await keySpentThisMonth(generations, userId, apiKey.id, {
    ...(session ? { session } : {}),
  })
  const check = checkMonthlyCap(cap, spent, cost)
  if (!check.ok)
    throw new UserError(capReachedMessage(cap, check.remaining), {
      code: API_KEY_CAP_CODE,
      details: { cost, cap, remaining: check.remaining },
    })
}

/** Refuses a run the balance cannot cover, before any platform call. */
async function requireCredits(userId: string, cost: number): Promise<void> {
  const balance = await getBalance(userId)
  if (!balance) throw new UserError(GENERATION_MESSAGES.accountMissing)
  if (balance.total < cost) throw await insufficientCredits(userId, cost)
}

/**
 * What a resubmit learned:
 * - accepted: the receipt is recorded (`queued`, with the request id);
 * - refunded: nothing was ever sent (no persisted submission), failed and refunded;
 * - rejected: the API refused it. A `pending_submit` run always follows an
 *   unclear attempt, so this does not prove that no request exists
 *   (decision 13.26): the run stays pending, and only the 15-minute rule
 *   closes it (reconcile.ts);
 * - rate_limited: a 429; no resubmit before its Retry-After (`nextAttemptAt`);
 * - unclear: no readable answer (or the receipt could not be written);
 * - skipped: another reconciler claimed it, or its Retry-After is not over.
 */
export type ResubmitResult =
  | { outcome: "accepted" | "refunded" | "unclear" | "skipped" }
  | { outcome: "rate_limited"; retryAfterMs: number }
  | { outcome: "rejected"; status: number; message: string }

/**
 * The reconciler's resubmit of a `pending_submit` run: the persisted body,
 * webhook URL and Hf-Expires-After with the same Idempotency-Key, so the
 * API replays the original request id if one was created, or creates it
 * now. Its first submit was unclear, so no refusal counts as definite.
 */
export async function resubmitGeneration(
  doc: GenerationDocument,
  options: {
    client?: HiggsfieldClient
    deadlineMs: number
    now?: Date
    provider?: ProviderRunDeps
  }
): Promise<ResubmitResult> {
  const { generations } = await getCollections()
  const now = options.now ?? new Date()
  if (!doc.submission) {
    await failGeneration(doc, "failed", GENERATION_MESSAGES.failed)
    return { outcome: "refunded" }
  }
  if (isProviderRun(doc)) {
    // Never sent (the deferred call did not run): the same one-call claim.
    const outcome = await startProviderRun(doc._id, options.provider)
    return { outcome: outcome === "skipped" ? "skipped" : "accepted" }
  }
  const notBefore = doc.submission.nextAttemptAt
  if (notBefore && notBefore.getTime() > now.getTime())
    return { outcome: "skipped" }
  const claimed = await generations.updateOne(
    { _id: doc._id, status: "pending_submit", updatedAt: doc.updatedAt },
    {
      $inc: { "submission.attempts": 1 },
      $set: { "submission.lastAttemptAt": now, updatedAt: now },
      $unset: { "submission.nextAttemptAt": "" },
    }
  )
  // Another reconciler run took it.
  if (claimed.modifiedCount === 0) return { outcome: "skipped" }
  const client = options.client ?? higgsfield()
  try {
    const receipt = await client.submit(doc.modelPath, doc.submission.body, {
      idempotencyKey: doc._id,
      ...(doc.submission.webhookUrl
        ? { webhookUrl: doc.submission.webhookUrl }
        : {}),
      ...(doc.submission.expiresAfter
        ? { expiresAfter: doc.submission.expiresAfter }
        : {}),
      deadlineMs: options.deadlineMs,
      maxAttempts: 2,
      afterUnclear: true,
    })
    return {
      outcome: (await accept(doc._id, receipt, client))
        ? "accepted"
        : "unclear",
    }
  } catch (caught) {
    alertOperator(caught, { generationId: doc._id, path: doc.modelPath })
    if (isIdempotencyMismatch(caught)) {
      // The key was used with another body: a request exists. Never a refund.
      console.error(
        "[generation][alert] resubmit body differs from the original",
        { generationId: doc._id }
      )
      return { outcome: "unclear" }
    }
    if (isRateLimited(caught)) {
      const retryAfterMs = await holdForRetryAfter(doc._id, caught, now)
      return { outcome: "rate_limited", retryAfterMs }
    }
    if (
      caught instanceof HiggsfieldError &&
      caught.kind === "http" &&
      caught.status >= 300 &&
      caught.status < 500 &&
      caught.status !== 409
    ) {
      console.error("[generation] resubmit refused after an unclear submit", {
        generationId: doc._id,
        path: doc.modelPath,
        status: caught.status,
        ...(caught.correlationId
          ? { correlationId: caught.correlationId }
          : {}),
      })
      return {
        outcome: "rejected",
        status: caught.status,
        message: userMessage(caught),
      }
    }
    return { outcome: "unclear" }
  }
}

/**
 * A 429 on an unclear submit: no resubmit before its Retry-After, which is
 * persisted as `submission.nextAttemptAt` (honoured on a later tick).
 * Returns the wait in ms (0 when the error is not a 429).
 */
async function holdForRetryAfter(
  generationId: string,
  caught: unknown,
  now = new Date()
): Promise<number> {
  if (!isRateLimited(caught)) return 0
  const wait = Math.max(1000, caught.retryAfterMs ?? 5000)
  const { generations } = await getCollections()
  await generations
    .updateOne(
      { _id: generationId, status: "pending_submit" },
      {
        $set: {
          "submission.nextAttemptAt": new Date(now.getTime() + wait),
        },
      }
    )
    .catch(() => undefined)
  return wait
}

/**
 * Writes the receipt, retrying a failed write; false when it could not be
 * written (the run stays `pending_submit` and a resubmit replays the id).
 */
async function accept(
  generationId: string,
  receipt: HfSubmitReceipt,
  client: HiggsfieldClient
): Promise<boolean> {
  for (let attempt = 1; attempt <= RECORD_ATTEMPTS; attempt++) {
    try {
      const outcome = await recordAccepted(generationId, receipt)
      if (outcome === "orphaned") {
        // The run was closed (and refunded) meanwhile. A cancel only takes
        // while the request is still queued, and then it is free; once it
        // runs, Higgsfield bills it, so the operator has to know.
        const cancel = await client
          .cancel(receipt.cancelUrl ?? receipt.requestId, {
            timeoutMs: 4000,
            attempts: 2,
          })
          .catch(() => "unreachable" as const)
        console.error("[generation][alert] accepted after the run was closed", {
          generationId,
          requestId: receipt.requestId,
          cancel,
        })
      }
      if (outcome === "conflict")
        console.error("[generation][alert] receipt request id differs", {
          generationId,
          requestId: receipt.requestId,
        })
      return outcome === "recorded" || outcome === "orphaned"
    } catch (caught) {
      console.error("[generation] could not record request id", {
        generationId,
        requestId: receipt.requestId,
        attempt,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    }
  }
  return false
}

/**
 * The request body, with inputs Higgsfield cannot reach (the development
 * media store, while talking to the real API) re-hosted through the
 * platform's upload URL (lib/higgsfield/inputs.ts).
 */
async function hostedRequest(
  plane: GenerationPlane,
  request: ResolvedPlane["request"],
  client: HiggsfieldClient
): Promise<ResolvedPlane["request"]> {
  const items = Object.values(plane.media).flatMap((list) => list ?? [])
  const local = [
    ...new Set(
      items.map((item) => item.url).filter((url) => needsPlatformHosting(url))
    ),
  ]
  if (local.length === 0) return request
  const hosted = new Map<string, string>()
  try {
    for (const url of local)
      hosted.set(url, await ensureFetchableInput(url, { client }))
  } catch (caught) {
    console.error("[generation] could not re-host a local reference", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    throw new UserError(GENERATION_MESSAGES.references)
  }
  const swap = (item: MediaItem): MediaItem => ({
    ...item,
    url: hosted.get(item.url) ?? item.url,
  })
  const media = Object.fromEntries(
    Object.entries(plane.media).map(([role, list]) => [
      role,
      (list ?? []).map(swap),
    ])
  ) as GenerationPlane["media"]
  return resolvePlane({ ...plane, media }).request
}
