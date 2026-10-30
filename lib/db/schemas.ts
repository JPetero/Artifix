import { z } from "zod"

import {
  BIO_MAX,
  BUTTON_LABEL_MAX,
  BUTTON_URL_MAX,
  checkButtonUrl,
  DISPLAY_NAME_MAX,
  isValidSlug,
  MAX_BUTTONS,
} from "../link-pages/validate"
import {
  CAST_KINDS,
  DESCRIPTION_MAX as CAST_DESCRIPTION_MAX,
  IMAGE_LABEL_MAX as CAST_IMAGE_LABEL_MAX,
  LOOK_OUTFIT_MAX,
  MAX_IMAGES as CAST_MAX_IMAGES,
  MAX_LOOK_IMAGES,
  MAX_LOOKS,
  NAME_MAX as CAST_NAME_MAX,
} from "../cast/limits"
import {
  CLIP_PROMPT_MAX,
  FILM_ASPECTS,
  MAX_CLIP_PRODUCTS,
  MAX_CLIPS,
  MAX_DURATION,
  MIN_DURATION,
  MUSIC_PROMPT_MAX,
  NARRATION_MAX,
  TITLE_MAX as FILM_TITLE_MAX,
} from "../films/limits"
import {
  MAX_TEXTS,
  STILL_MOTIONS,
  TEXT_MAX,
  TEXT_POSITIONS,
  TEXT_STYLES,
  TEXT_ANIMATIONS,
  LOGO_CORNERS,
  MAX_PIPS,
  TEXT_COLORS,
  TEXT_FONTS,
  type TextColor,
  type TextFont,
  TRANSITIONS,
} from "../films/timeline"
import { PLATFORMS } from "../clipper/captions"

/**
 * Document shapes for every collection in build brief §6. Validate with these
 * at the boundaries (inserts, admin edits, seed scripts); the inferred types
 * also type `getCollections()`. Collections whose `_id` is not listed here
 * use the driver's ObjectId.
 *
 * Unique sparse indexes (`hfRequestId`, `paddleCustomerId`) skip only absent
 * fields: leave them unset rather than writing `null`.
 */

/** Lower-case UUIDv4 (decision 3.3: the generation id is also the Idempotency-Key). */
export const uuidV4 = z
  .uuidv4()
  .refine((value) => value === value.toLowerCase(), "must be lower-case")

const id = z.string().min(1)
const count = z.int().nonnegative()
const httpsOrHttpUrl = z.url({ protocol: /^https?$/ })
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * Model inputs and uploads: the docs require public HTTPS inputs (decision
 * 8.3). Plain http is accepted only on a loopback host, which is where the
 * development media store serves from (lib/storage/local.ts); production
 * stores are https, and submitGeneration refuses loopback URLs there.
 */
export const mediaUrlSchema = z
  .url({ protocol: /^https?$/ })
  .refine((value) => {
    const url = new URL(value)
    return url.protocol === "https:" || LOOPBACK_HOSTS.has(url.hostname)
  }, "must be an https URL")

export const SURFACES = ["image", "video", "audio"] as const
export const MEDIA_KINDS = ["image", "video", "audio"] as const
/** Mirrors `MediaRole` in generation/catalog/types.ts. */
export const MEDIA_ROLES = [
  "start",
  "end",
  "reference",
  "video",
  "audio",
  "source",
] as const

export const surfaceSchema = z.enum(SURFACES)
export const mediaKindSchema = z.enum(MEDIA_KINDS)

/** Primitive setting values, as the catalog's setting fields produce them. */
export const settingsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean()])
)

// users (shared with the Auth.js adapter) --------------------------------

/** "support": read-only users and generations plus moderation (decision 13.37). */
export const USER_ROLES = ["user", "admin", "support"] as const
/** Mature content permission overrides (decision 13.31). */
export const MATURE_GRANTS = ["auto", "granted", "blocked"] as const
/** Plans from decision 13.14; amounts live in lib/billing/plans.ts. */
export const PLANS = ["free", "starter", "plus", "ultra"] as const
export const BILLING_INTERVALS = ["monthly", "annual"] as const

/**
 * The Paddle subscription behind `plan` (decisions 13.28, 13.39), kept in
 * sync by the Paddle webhook. `eventAt` is the `occurred_at` time of the
 * last event applied, so an older event delivered late never overwrites a
 * newer state.
 */
export const userSubscriptionSchema = z.object({
  id: z.string().startsWith("sub_"),
  status: z.string().min(1),
  plan: z.enum(PLANS),
  interval: z.enum(BILLING_INTERVALS),
  priceId: z.string().min(1),
  cancelAtPeriodEnd: z.boolean(),
  currentPeriodEnd: z.date().optional(),
  eventAt: z.date(),
})

/** Set by an approved refund or chargeback (brief §8): the admin page lists flagged accounts. */
export const billingReviewSchema = z.object({
  reason: z.string().min(1),
  /** Credits the clawback could not take back (already spent). */
  shortfall: count,
  flaggedAt: z.date(),
  ref: z.string().min(1),
})

/** Fields we add to the adapter's user document (set in `events.createUser`). */
export const userExtensionSchema = z.object({
  role: z.enum(USER_ROLES),
  paddleCustomerId: z.string().startsWith("ctm_").optional(),
  /** Balances per bucket; only the ledger changes them, never below zero. */
  credits: z.object({ subscription: count, topup: count }),
  plan: z.enum(PLANS),
  planRenewsAt: z.date().optional(),
  subscription: userSubscriptionSchema.optional(),
  billingReview: billingReviewSchema.optional(),
  /**
   * The last paid invoice the subscription bucket was reset for. A reset
   * that needed no change writes no ledger entry, so this keeps a
   * redelivered invoice from resetting the bucket again.
   */
  subscriptionResetRef: z.string().min(1).optional(),
  /**
   * Why `role` is "admin" (decision 13.28): "env" when ADMIN_EMAILS lists the
   * email (removed from the list → demoted at the next sign-in), "manual"
   * when granted by `pnpm admin:grant` (kept until revoked there).
   */
  adminSource: z.enum(["env", "manual"]).optional(),
  /** When the 18+ / Terms / Privacy consent was given (decision 13.18). */
  termsAcceptedAt: z.date().optional(),
  /**
   * Mature content permission (decision 13.31, lib/mature): "auto" (absent)
   * follows the usage rule, "granted" / "blocked" are an admin's override.
   */
  matureGrant: z.enum(MATURE_GRANTS).optional(),
  /** The admin who last granted or blocked it, and when. */
  matureGrantedBy: id.optional(),
  matureGrantedAt: z.date().optional(),
  /** The user's own switch; it only takes effect while they are eligible. */
  matureOptIn: z.boolean().optional(),
  /**
   * Touched inside every submit transaction, so two submits by one user
   * write-conflict and run one after the other: the per-user concurrency
   * count then stays exact (lib/generations/submit.ts).
   */
  lastSubmitAt: z.date().optional(),
  createdAt: z.date(),
})

/** Fields the Auth.js MongoDB adapter writes. */
export const adapterUserSchema = z.object({
  name: z.string().nullish(),
  email: z.email(),
  emailVerified: z.date().nullable(),
  image: z.string().nullish(),
})

export const userSchema = adapterUserSchema.extend(userExtensionSchema.shape)

export type UserExtension = z.infer<typeof userExtensionSchema>
export type UserDocument = z.infer<typeof userSchema>

/** Extension fields for a brand-new account (no credits until the ledger grants them). */
export function newUserExtension(now: Date): UserExtension {
  return {
    role: "user",
    credits: { subscription: 0, topup: 0 },
    plan: "free",
    createdAt: now,
  }
}

// generations --------------------------------------------------------------

export const GENERATION_STATUSES = [
  "pending_submit",
  "queued",
  "in_progress",
  "completed",
  "failed",
  "nsfw",
  "canceled",
] as const
export const TERMINAL_STATUSES = [
  "completed",
  "failed",
  "nsfw",
  "canceled",
] as const

export type GenerationStatus = (typeof GENERATION_STATUSES)[number]
export type TerminalStatus = (typeof TERMINAL_STATUSES)[number]

export function isTerminalStatus(status: string): status is TerminalStatus {
  return (TERMINAL_STATUSES as readonly string[]).includes(status)
}

export const generationMediaSchema = z.object({
  role: z.enum(MEDIA_ROLES),
  kind: mediaKindSchema,
  /** An upload or output the user owns; submitGeneration checks (decision 8.3). */
  url: mediaUrlSchema,
})

export const generationOutputSchema = z.object({
  kind: mediaKindSchema,
  /**
   * What the feed shows: our storage URL once copied. Before that it is the
   * Higgsfield URL, which only a completed run whose copy is still pending
   * past the grace period ever exposes (`copyPending`).
   */
  url: httpsOrHttpUrl,
  /** Set once the output is copied to storage (`u/{userId}/{generationId}/{n}.{ext}`). */
  r2Key: z.string().min(1).optional(),
  width: z.int().positive().optional(),
  height: z.int().positive().optional(),
  durationSec: z.number().positive().optional(),
  /** The Higgsfield URL, kept until the copy succeeds (it works until `expiresAt`). */
  sourceUrl: httpsOrHttpUrl.optional(),
  contentType: z.string().min(1).optional(),
  bytes: count.optional(),
  /** Batch slot from Ads Studio (`images[].index`). */
  index: count.optional(),
  /** When the copy to storage finished; unset while it is pending. */
  copiedAt: z.date().optional(),
  /** Failed copy attempts, for alerting. */
  copyAttempts: count.optional(),
  /**
   * The copy was given up (at `expiresAt` or after the retry cap): `url`
   * is a platform URL that no longer works (decision 13.26).
   */
  unavailable: z.literal(true).optional(),
})

/** A count of consecutive events and when the first of them happened. */
const streakSchema = z.object({ count, since: z.date() })

/** Token counts by kind, as a token-billed provider reports them. */
export const tokenUsageSchema = z.object({
  textInput: count,
  imageInput: count,
  imageOutput: count,
  textOutput: count,
})

export type TokenUsage = z.infer<typeof tokenUsageSchema>

/**
 * What a token reserve was computed from (decision 13.36), stored at submit
 * so the settle prices the reported usage with the same rates and policy.
 */
export const tokenReserveSchema = z.object({
  /** The reserve's USD (the upper bound) and its token breakdown. */
  usd: z.number().nonnegative(),
  tokens: tokenUsageSchema,
  /** Higgsfield's consumer price for the configuration, when referenced. */
  hfUsd: z.number().nonnegative().optional(),
  usdPerMillion: z.object({
    textInput: z.number().nonnegative(),
    imageInput: z.number().nonnegative(),
    imageOutput: z.number().nonnegative(),
    textOutput: z.number().nonnegative(),
  }),
  policy: z.object({
    markup: z.number().positive(),
    creditUsd: z.number().positive(),
    targetShare: z.number().nonnegative(),
    floorCreditsPerUsd: z.number().nonnegative(),
  }),
})

export type TokenReserve = z.infer<typeof tokenReserveSchema>

export const generationSchema = z.object({
  _id: uuidV4,
  userId: id,
  projectId: uuidV4.optional(),
  surface: surfaceSchema,
  modelId: z.string().min(1),
  /** REST path from the catalog, never from the client. */
  modelPath: z.string().min(1),
  /**
   * The direct provider that runs it (decision 13.33); absent for
   * Higgsfield. `hfRequestId` then holds the provider's own id for an
   * asynchronous operation, and stays unset for a synchronous call.
   */
  platform: z.enum(["google", "openai", "elevenlabs", "byteplus"]).optional(),
  prompt: z.string(),
  settings: settingsSchema,
  media: z.array(generationMediaSchema),
  status: z.enum(GENERATION_STATUSES),
  hfRequestId: z.string().min(1).optional(),
  /** The receipt's `status_url` and `cancel_url` (docs: use the returned URLs). */
  hfStatusUrl: z.string().min(1).optional(),
  hfCancelUrl: z.string().min(1).optional(),
  /** The last raw status Higgsfield reported, parsed leniently (decision 3.11). */
  hfStatus: z.string().min(1).optional(),
  /** When Higgsfield reported `completed`; the copy to storage follows. */
  hfCompletedAt: z.date().optional(),
  /** When Higgsfield deletes the outputs (`expires_at`). */
  expiresAt: z.date().optional(),
  /**
   * The exact request (decision 3.3): the serialized body, webhook URL and
   * Hf-Expires-After, so every resubmit with the same Idempotency-Key is
   * byte-identical.
   */
  submission: z
    .object({
      body: z.string(),
      webhookUrl: z.string().min(1).optional(),
      expiresAfter: z.int().min(3600).optional(),
      attempts: count,
      lastAttemptAt: z.date().optional(),
      /** A 429's Retry-After: the reconciler resubmits no earlier. */
      nextAttemptAt: z.date().optional(),
    })
    .optional(),
  /** Last time a finalizer asked Higgsfield about this run. */
  checkedAt: z.date().optional(),
  /** Consecutive status 404s; the run is lost only once they persist (LOST_AFTER_NOT_FOUND). */
  hfNotFound: streakSchema.optional(),
  /** Past the 15-minute mark: consecutive last looks that got no answer. */
  lookFailures: streakSchema.optional(),
  /** A completed run with outputs still being copied (retried until `expiresAt`). */
  copyPending: z.literal(true).optional(),
  /** The next copy retry (exponential backoff, COPY_RETRY). */
  nextCopyAt: z.date().optional(),
  /** Copy rounds that failed since the run completed on platform URLs. */
  copyRetries: count.optional(),
  /** When the copy was given up and the remaining outputs marked unavailable. */
  copyGaveUpAt: z.date().optional(),
  /** One finalizer copies at a time. */
  copyLeaseUntil: z.date().optional(),
  /** The lease holder's token: only it releases the lease. */
  copyLeaseToken: z.string().min(1).optional(),
  /** Batch workflows' unsuccessful slots (`errors[]`), counted. */
  batchErrors: count.optional(),
  /** Extra artifacts (zip, mov, …) whose shape is not documented, by field name. */
  artifacts: z.array(z.string().min(1)).optional(),
  /** Credits debited at submit (what the user was charged; 0 for waived runs). */
  cost: count,
  /** The run's price in credits (priceFor), whether or not it was charged. */
  listCost: count.optional(),
  /** Higgsfield's USD cost behind `listCost`. */
  listUsd: z.number().nonnegative().optional(),
  /** Set when the charge was waived: admins generate without credits (decision 13.28). */
  chargeWaived: z.literal("admin").optional(),
  /**
   * Token-billed runs (`token_reserve` rules, decision 13.36): the credits
   * reserved at submit (the upper bound, also `listCost`), what the reserve
   * was computed from, the provider's reported usage, and the settled
   * actual cost. `cost` drops to `actualCredits` when the settle refunds
   * the difference (`generation_settle`).
   */
  reservedCredits: count.optional(),
  tokenReserve: tokenReserveSchema.optional(),
  usage: tokenUsageSchema.optional(),
  actualUsd: z.number().nonnegative().optional(),
  actualCredits: count.optional(),
  settledAt: z.date().optional(),
  outputs: z.array(generationOutputSchema),
  /** Plain-language error shown on the tile. */
  error: z.string().optional(),
  isPublic: z.boolean(),
  publishedAt: z.date().optional(),
  presetId: id.optional(),
  /**
   * The personal API key that started the run through the MCP endpoint
   * (decision 13.73); absent for runs made on the website. Its monthly cap
   * sums the cost of these runs.
   */
  apiKeyId: uuidV4.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
  finishedAt: z.date().optional(),
  /**
   * Set when the user deletes the generation. The document stays, with its
   * hfRequestId, for the Phase 3 platform DELETE (decision 8.8) and billing.
   */
  deletedAt: z.date().optional(),
  /** Deleted, but its storage objects or platform data are not removed yet. */
  purgePending: z.literal(true).optional(),
  /** The next purge retry (exponential backoff, PURGE_RETRY). */
  nextPurgeAt: z.date().optional(),
  /** Purge attempts that failed. */
  purgeAttempts: count.optional(),
  /** When the storage objects and the platform request data were removed. */
  purgedAt: z.date().optional(),
})

export type GenerationMedia = z.infer<typeof generationMediaSchema>
export type GenerationOutput = z.infer<typeof generationOutputSchema>
export type GenerationDocument = z.infer<typeof generationSchema>

// projects, uploads ---------------------------------------------------------

export const projectNameSchema = z.string().trim().min(1).max(80)

export const projectSchema = z.object({
  _id: uuidV4,
  userId: id,
  name: projectNameSchema,
  coverGenerationId: uuidV4.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const UPLOAD_STATUSES = ["pending", "complete"] as const

/**
 * `/api/upload` writes a `pending` row for every ticket it issues; recordUpload
 * completes it after the browser's PUT. Only complete rows are library items
 * or valid model inputs, so a client cannot claim a URL we never issued.
 */
export const uploadSchema = z.object({
  _id: uuidV4,
  userId: id,
  kind: mediaKindSchema,
  publicUrl: mediaUrlSchema,
  /** The storage key (`u/{userId}/uploads/{uuid}.{ext}`). */
  key: z.string().min(1).optional(),
  contentType: z.string().min(1),
  /** The size the ticket signed; recordUpload requires the same. */
  bytes: count,
  name: z.string().optional(),
  status: z.enum(UPLOAD_STATUSES),
  /** Pending rows only: the TTL index drops an unfinished ticket's row. */
  expiresAt: z.date().optional(),
  /**
   * Videos: the length in seconds from the MP4 `mvhd` box, probed the first
   * time a price needs it (lib/billing/media-duration.ts, decision 13.28).
   */
  durationSec: z.number().positive().optional(),
  createdAt: z.date(),
})

export type ProjectDocument = z.infer<typeof projectSchema>
export type UploadDocument = z.infer<typeof uploadSchema>

// credit_ledger (append-only) ----------------------------------------------

export const CREDIT_BUCKETS = ["subscription", "topup"] as const
export const LEDGER_REASONS = [
  "generation_debit",
  "generation_refund",
  "subscription_grant",
  "subscription_reset",
  "topup_purchase",
  "signup_bonus",
  "admin_adjust",
  "payment_refund",
  /** The unused part of a token reserve, returned on completion (decision 13.36). */
  "generation_settle",
] as const

export type CreditBucket = (typeof CREDIT_BUCKETS)[number]
export type LedgerReason = (typeof LEDGER_REASONS)[number]

/**
 * One balance change. The unique `{reason, refType, refId}` index makes every
 * grant, debit and refund idempotent (decision 13.15): a generation debit and
 * its refund both use `refType: "generation"`, `refId: generation._id`.
 */
export const creditLedgerSchema = z.object({
  userId: id,
  delta: z.int().refine((value) => value !== 0, "delta must not be 0"),
  bucket: z.enum(CREDIT_BUCKETS),
  reason: z.enum(LEDGER_REASONS),
  /** What `refId` points at, e.g. "generation", "paddle_transaction", "user". */
  refType: z.string().min(1),
  refId: z.string().min(1),
  /** The bucket's balance after this entry. */
  balanceAfter: count,
  note: z.string().optional(),
  /** Top-up purchases and their clawbacks: the Paddle transaction (`txn_…`). */
  paymentId: z.string().min(1).optional(),
  /** admin_adjust: the admin's user id. */
  adminId: id.optional(),
  createdAt: z.date(),
})

export type CreditLedgerEntry = z.infer<typeof creditLedgerSchema>

// webhook dedupe -------------------------------------------------------------

export const BILLING_EVENT_STATUSES = [
  "processing",
  "processed",
  "failed",
] as const

/**
 * Inserted before an event is handled (insert-first dedupe). `processedAt`
 * is the claim time while `status` is "processing", then the finish time.
 */
export const billingEventSchema = z.object({
  /** Paddle's `event_id`. */
  _id: z.string().startsWith("evt_"),
  provider: z.literal("paddle"),
  type: z.string().min(1),
  processedAt: z.date(),
  status: z.enum(BILLING_EVENT_STATUSES).optional(),
  receivedAt: z.date().optional(),
  attempts: count.optional(),
  /** The error name of the last failed attempt (never a message). */
  error: z.string().optional(),
})

export const hfWebhookEventSchema = z.object({
  requestId: z.string().min(1),
  /** Raw status from the delivery, parsed leniently (decision 3.11). */
  status: z.string().min(1),
  /** Standard Webhooks `webhook-id`, when present. */
  webhookId: z.string().min(1).optional(),
  receivedAt: z.date(),
  /** Set once the re-fetched status was applied; a redelivery before that is processed again. */
  processedAt: z.date().optional(),
})

export type BillingEventDocument = z.infer<typeof billingEventSchema>
export type HfWebhookEventDocument = z.infer<typeof hfWebhookEventSchema>

// presets (Effects) ----------------------------------------------------------

/**
 * A file served by this site (`/effect-covers/<category>.svg`, our own
 * art): an absolute path with plain segments, never a protocol-relative
 * `//host` URL.
 */
export const sitePathSchema = z
  .string()
  .regex(/^\/(?!\/)[A-Za-z0-9._~\-/]+$/, "must be a site path")

/**
 * One input an effect asks for, mapped onto a media role of the backing
 * model (decision 6.14): a start frame, a reference image, a source video.
 */
export const presetInputSchema = z.object({
  role: z.enum(MEDIA_ROLES),
  kind: mediaKindSchema,
  label: z.string().trim().min(1).max(60),
  required: z.boolean(),
  hint: z.string().trim().max(120).optional(),
})

export const presetSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be a kebab-case slug"),
  title: z.string().min(1),
  surface: surfaceSchema,
  modelId: z.string().min(1),
  /**
   * The prompt the effect sends. `{subject}` marks the one slot the user
   * fills ("a ceramic mug"); a template without it is a complete prompt
   * (lib/presets/template.ts).
   */
  promptTemplate: z.string(),
  settings: settingsSchema,
  /** A storage URL (image or looping video), or a site path to own art. */
  coverUrl: z.union([httpsOrHttpUrl, sitePathSchema]),
  category: z.string().min(1),
  order: z.int(),
  active: z.boolean(),
  /** One or two sentences for the gallery and the detail page. */
  description: z.string().trim().max(400).optional(),
  /** What the user attaches; empty for a prompt-only effect. */
  inputs: z.array(presetInputSchema).max(6).optional(),
  /** The backing model's input mode (`mediaModes` id), when it has modes. */
  inputMode: z.string().min(1).optional(),
  /** Placeholder for the `{subject}` slot, e.g. "your product". */
  subjectHint: z.string().trim().max(60).optional(),
  createdAt: z.date().optional(),
  updatedAt: z.date().optional(),
})

export type PresetInputDocument = z.infer<typeof presetInputSchema>
export type PresetDocument = z.infer<typeof presetSchema>

// site_media (decision 13.34) ------------------------------------------------

/**
 * One piece of showcase media made with the app (`pnpm media:showcase`):
 * the Explore hero, model card previews, effect covers, studio art, empty
 * states and the sign-in story. `_id` is the slot key
 * (lib/site/media-keys.ts); a slot without a document shows our SVG art.
 */
export const siteMediaSchema = z.object({
  _id: z
    .string()
    .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, "must be a slot key")
    .max(120),
  /** A storage URL, or a site path to our own art. */
  url: z.union([httpsOrHttpUrl, sitePathSchema]),
  kind: z.enum(["image", "video"]),
  /** Alt text; empty for a decorative slot. */
  alt: z.string().max(300),
  /** The generation it came from, in the generating admin's library. */
  generationId: z.string().optional(),
  modelId: z.string().optional(),
  prompt: z.string().max(10_000).optional(),
  /** Higgsfield's API cost in USD (the price table's quote), when known. */
  apiUsd: z.number().nonnegative().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type SiteMediaDocument = z.infer<typeof siteMediaSchema>

// link_pages (decision 13.64) ------------------------------------------------

export const linkPageButtonSchema = z.object({
  label: z.string().trim().min(1).max(BUTTON_LABEL_MAX),
  /** An https:// URL in its normalized form (checkButtonUrl). */
  url: z
    .string()
    .max(BUTTON_URL_MAX)
    .refine((value) => {
      const check = checkButtonUrl(value)
      return check.ok && check.url === value
    }, "must be an https URL"),
})

/**
 * A link-in-bio page, public at /l/[slug]. `slug` is unique across all
 * users (lower-case). `avatarUrl` is one of the owner's own image outputs
 * or uploads, checked when it is set. `adult` puts an 18+ gate in front of
 * the page; `aiCharacter` shows the "AI-generated character" label.
 * `disabled` is set by staff only (/admin/link-pages): the page answers 404.
 */
export const linkPageSchema = z.object({
  _id: uuidV4,
  userId: id,
  slug: z.string().refine(isValidSlug, "must be a valid slug"),
  displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX),
  bio: z.string().max(BIO_MAX),
  avatarUrl: mediaUrlSchema.optional(),
  buttons: z.array(linkPageButtonSchema).max(MAX_BUTTONS),
  adult: z.boolean(),
  aiCharacter: z.boolean(),
  disabled: z.boolean().optional(),
  disabledAt: z.date().optional(),
  /** The staff member who disabled it. */
  disabledBy: id.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type LinkPageDocument = z.infer<typeof linkPageSchema>

// api_keys (decision 13.73) ---------------------------------------------------

/**
 * A personal API key for the MCP endpoint. Only the SHA-256 `hash` of the
 * key is stored (unique), with its visible `prefix` (`afx_` + 8
 * characters). `monthlyCreditCap` (null: none) caps the credits the key's
 * generations may cost per calendar month (UTC). A revoked key
 * (`revokedAt`) is refused and stays listed for the owner's records.
 */
export const apiKeySchema = z.object({
  _id: uuidV4,
  userId: id,
  name: z.string().trim().min(1).max(40),
  prefix: z.string().regex(/^afx_[A-Za-z0-9_-]{8}$/),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  monthlyCreditCap: z.int().min(1).max(1_000_000).nullable(),
  createdAt: z.date(),
  lastUsedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
})

export type ApiKeyDocument = z.infer<typeof apiKeySchema>

// model_pricing (decision 13.13) ---------------------------------------------

/**
 * USD rates chosen by settings. The first entry whose `when` values all equal
 * the request's settings wins; an entry with an empty `when` is the fallback.
 * Example: `[{ when: { resolution: "1080p" }, usd: 0.15 }, { when: {}, usd: 0.1 }]`.
 */
export const pricingRatesSchema = z
  .array(
    z.object({
      when: settingsSchema.default({}),
      usd: z.number().nonnegative(),
    })
  )
  .min(1)

export const pricingRuleSchema = z.discriminatedUnion("type", [
  /** USD per generated second: rate × the duration setting. */
  z.object({
    type: z.literal("per_second"),
    rates: pricingRatesSchema,
    /** Setting that holds the output duration in seconds. */
    durationSetting: z.string().min(1).default("duration"),
  }),
  /** USD per generated image: rate × the image count (1 when unset). */
  z.object({
    type: z.literal("per_image"),
    rates: pricingRatesSchema,
    /** Setting that holds the number of images, if the model has one. */
    countSetting: z.string().min(1).optional(),
  }),
  /**
   * USD per second of the source video (Genjutsu, motion control, video
   * edits whose output follows the source): rate × source seconds, each
   * source rounded up to whole seconds after the `maxSourceSeconds` trim.
   */
  z.object({
    type: z.literal("per_source_second"),
    rates: pricingRatesSchema,
    /** Media roles whose video durations are billed. */
    sourceRoles: z.array(z.enum(MEDIA_ROLES)).min(1).default(["source"]),
    /** The model trims longer sources to this many seconds. */
    maxSourceSeconds: z.number().positive().optional(),
    /** The shortest source the model accepts (the "from" price). */
    minSourceSeconds: z.number().positive().optional(),
  }),
  /**
   * Seedance video tokens: ceil(height × width × (input video seconds +
   * generated seconds) × fps / divisor) tokens, at `rates` USD per 1,000 tokens.
   */
  z.object({
    type: z.literal("seedance_tokens"),
    rates: pricingRatesSchema,
    durationSetting: z.string().min(1).default("duration"),
    fps: z.int().positive().default(24),
    divisor: z.int().positive().default(1024),
    /** Output pixels (height × width) by setting, e.g. resolution 720p → 921,600. */
    pixels: z
      .array(
        z.object({
          when: settingsSchema.default({}),
          value: z.int().positive(),
        })
      )
      .min(1)
      .optional(),
    /** Media roles whose video durations count as input video seconds. */
    inputRoles: z.array(z.enum(MEDIA_ROLES)).default(["source", "video"]),
    /** No duration setting: the output is as long as the source (video edit). */
    outputFromSource: z.boolean().optional(),
  }),
  /** A fixed USD price per job. */
  z.object({
    type: z.literal("flat"),
    usd: z.number().nonnegative(),
  }),
  /**
   * USD per 1,000 characters of the prompt (text to speech, decision
   * 13.33): rate × the trimmed prompt's length / 1,000.
   */
  z.object({
    type: z.literal("per_character"),
    rates: pricingRatesSchema,
  }),
  /**
   * Token-billed models (GPT Image 2.5, decision 13.36): the price is a
   * reserve, an upper bound of the tokens the request can use at the
   * provider's per-token rates, debited at submit; on completion the
   * provider's reported usage settles it and the difference is refunded.
   *
   * - Output image tokens: the provider's documented formula from the
   *   image's width and height and the quality's patch count
   *   (`outputPatches`), times the image count.
   * - Prompt tokens: at most `textTokensPerChar` per UTF-16 unit (a
   *   byte-level BPE token is at least one UTF-8 byte, and one unit is at
   *   most 3 bytes) plus `textTokensOverhead`.
   * - Input images: `inputImageTokens` per attached image of
   *   `inputImageRoles` (no per-image count is documented: a bound).
   * - Text output tokens (undocumented): `outputTextTokens` per image.
   */
  z.object({
    type: z.literal("token_reserve"),
    /** USD per 1M tokens, from the provider's pricing page. */
    usdPerMillion: z.object({
      textInput: z.number().nonnegative(),
      imageInput: z.number().nonnegative(),
      imageOutput: z.number().nonnegative(),
      textOutput: z.number().nonnegative(),
    }),
    /** Quality value → the long side's patch count (the docs' calculator). */
    outputPatches: z
      .record(z.string().min(1), z.int().positive())
      .refine((value) => Object.keys(value).length > 0, "needs a quality"),
    qualitySetting: z.string().min(1).default("quality"),
    /** Setting that holds "WIDTHxHEIGHT". */
    sizeSetting: z.string().min(1).default("size"),
    countSetting: z.string().min(1).optional(),
    inputImageTokens: z.int().nonnegative(),
    inputImageRoles: z.array(z.enum(MEDIA_ROLES)).min(1).default(["reference"]),
    textTokensPerChar: z.number().positive().default(3),
    textTokensOverhead: z.int().nonnegative().default(64),
    outputTextTokens: z.int().nonnegative().default(0),
  }),
])

/**
 * Higgsfield's consumer price for a model (higgsfield.ai, decision 13.31),
 * the base of our "30% under" target. Each point names the configuration
 * (`when`, optionally limited to some workflows) and the consumer price per
 * unit of the model's rule: per output second (per_second, seedance_tokens),
 * per source second (per_source_second), per image (per_image) or per run
 * (flat). The first matching point wins; a configuration no point matches
 * has no reference.
 */
export const priceReferenceSchema = z.object({
  /** Where the prices came from, e.g. "higgsfield.ai/pricing 2026-10-24". */
  source: z.string().min(1),
  points: z
    .array(
      z.object({
        workflows: z.array(z.string().min(1)).min(1).optional(),
        when: settingsSchema.default({}),
        usdPerUnit: z.number().positive(),
        /** What the site shows, e.g. "Kling 3.0 720p ~7 credits/5s". */
        label: z.string().min(1).optional(),
      })
    )
    .min(1),
})

export const modelPricingSchema = z.object({
  modelId: z.string().min(1),
  /** The entry's rule; a workflow listed in `workflows` uses its own. */
  rule: pricingRuleSchema,
  /** Rules per catalog workflow id (each workflow is one REST path). */
  workflows: z.record(z.string(), pricingRuleSchema).optional(),
  /** Higgsfield's consumer price (the target's base); absent: no reference. */
  reference: priceReferenceSchema.optional(),
  /** Where the USD rates came from, e.g. "console 2026-10-24 (sale)". */
  source: z.string().min(1),
  /** How the rates were derived, when not read off one sample. */
  notes: z.array(z.string()).optional(),
  /** `false` hides the model (brief §7). */
  enabled: z.boolean(),
  /** Set by an owner override (/admin): the seed script never overwrites it. */
  overriddenAt: z.date().optional(),
  overriddenBy: id.optional(),
  updatedAt: z.date(),
})

export type PricingRates = z.infer<typeof pricingRatesSchema>
export type PricingRule = z.infer<typeof pricingRuleSchema>
/** A rule before defaults are applied (what JSON and the browser carry). */
export type PricingRuleInput = z.input<typeof pricingRuleSchema>
export type PriceReference = z.infer<typeof priceReferenceSchema>
export type PriceReferenceInput = z.input<typeof priceReferenceSchema>
export type ModelPricingDocument = z.infer<typeof modelPricingSchema>

// rate_limits, reports -------------------------------------------------------

export const rateLimitSchema = z.object({
  /**
   * One document per window, so the window start is part of the key, e.g.
   * "magic-link:email:<hash>:<windowStartMs>" (the key is unique, and the
   * TTL monitor may lag `expiresAt` by a minute).
   */
  key: z.string().min(1),
  count,
  /** TTL index removes the document after this time. */
  expiresAt: z.date(),
})

/** Why a published generation was reported (lib/community/rules.ts labels them). */
export const REPORT_REASONS = [
  "sexual",
  "violence",
  "hate",
  "harassment",
  "minor-safety",
  "copyright",
  "spam",
  "other",
] as const

export type ReportReason = (typeof REPORT_REASONS)[number]

/** How an admin closed a report (the moderation queue, brief §9 /admin). */
export const REPORT_RESOLUTIONS = ["unpublished", "dismissed"] as const

/**
 * A community report (brief §10). One open report per reporter and
 * generation: reporting again updates it. The admin queue reads the open
 * ones (`resolvedAt` unset), grouped by `generationId`.
 */
export const reportSchema = z.object({
  generationId: uuidV4,
  reporterId: id,
  reason: z.string().trim().min(1).max(500),
  createdAt: z.date(),
  resolvedAt: z.date().optional(),
  /** The reporter's own words, optional. */
  note: z.string().trim().max(500).optional(),
  /** The generation's owner at report time, for the moderation queue. */
  ownerId: id.optional(),
  updatedAt: z.date().optional(),
  resolution: z.enum(REPORT_RESOLUTIONS).optional(),
  /** The admin who resolved it. */
  resolvedBy: id.optional(),
})

export type RateLimitDocument = z.infer<typeof rateLimitSchema>
export type ReportDocument = z.infer<typeof reportSchema>

// affiliates and payouts (decision 13.30) -----------------------------------

/** Affiliate codes: 4–24 characters of A–Z, 0–9 and "-", stored upper-case. */
export const AFFILIATE_CODE_PATTERN = /^[A-Z0-9-]{4,24}$/

export const affiliateCodeValueSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .regex(AFFILIATE_CODE_PATTERN, "must be 4–24 letters, digits or hyphens")
  )

const cents = z.int()
const percent = z.int().min(1).max(90)

/**
 * One affiliate code. `code` is unique and upper-case (so codes compare
 * case-insensitively). Checkout attaches a shared Paddle discount after
 * checking the code (decision 13.39), so a code needs no provider sync.
 */
export const affiliateCodeSchema = z.object({
  code: z.string().regex(AFFILIATE_CODE_PATTERN),
  affiliateUserId: id,
  discountPercent: percent,
  commissionPercent: percent,
  windowMonths: z.int().min(1).max(36),
  active: z.boolean(),
  maxRedemptions: z.int().positive().optional(),
  /** Customers attributed to this code (one per customer, for life). */
  redemptions: count,
  createdBy: id,
  createdAt: z.date(),
  updatedAt: z.date(),
  note: z.string().trim().max(200).optional(),
  deactivatedAt: z.date().optional(),
})

/**
 * A customer's attribution: one per customer for life, written on their
 * first successful payment with a code. The discount and the commission
 * apply to payments before `windowEndsAt`.
 */
export const affiliateReferralSchema = z.object({
  customerUserId: id,
  code: z.string().regex(AFFILIATE_CODE_PATTERN),
  affiliateUserId: id,
  discountPercent: percent,
  commissionPercent: percent,
  firstPaidAt: z.date(),
  windowEndsAt: z.date(),
  /** The payment that created it ("paddle_transaction" and its id). */
  sourceType: z.string().min(1),
  sourceId: z.string().min(1),
  createdAt: z.date(),
})

export const EARNING_KINDS = ["commission", "reversal", "adjustment"] as const
export const EARNING_STATUSES = ["pending", "available"] as const

/**
 * The commission ledger: append-only amounts, idempotent on
 * `{source, sourceId}`. Entries start "pending" and become "available"
 * after the refund hold (`availableAt`); withdrawals spend available funds
 * (payout_requests). A reversal is a negative entry.
 */
export const affiliateEarningSchema = z.object({
  affiliateUserId: id,
  kind: z.enum(EARNING_KINDS),
  amountCents: cents.refine((value) => value !== 0, "must not be 0"),
  currency: z.literal("usd"),
  status: z.enum(EARNING_STATUSES),
  availableAt: z.date(),
  releasedAt: z.date().optional(),
  /** What `sourceId` names: "paddle_transaction", "paddle_adjustment", "admin". */
  source: z.string().min(1),
  sourceId: z.string().min(1),
  /** The payment this entry is about (billing_payments.sourceId). */
  paymentSourceId: z.string().min(1).optional(),
  customerUserId: id.optional(),
  code: z.string().optional(),
  /** The net amount the commission was computed on (cents, ex tax). */
  baseCents: cents.optional(),
  note: z.string().max(200).optional(),
  createdBy: id.optional(),
  createdAt: z.date(),
})

export const PAYMENT_KINDS = ["subscription", "topup"] as const

/**
 * Every customer payment we saw through the Paddle webhook (a completed
 * transaction), for the admin revenue view. Amounts in cents: gross before
 * the discount, the discount, tax, and `netCents` (paid, ex tax).
 * `refundedCents` sums the approved refund and chargeback adjustments
 * (`adjustmentIds`, each counted once).
 */
export const billingPaymentSchema = z.object({
  source: z.enum(["paddle_transaction"]),
  sourceId: z.string().min(1),
  userId: id,
  kind: z.enum(PAYMENT_KINDS),
  currency: z.string().min(3),
  grossCents: count,
  discountCents: count,
  taxCents: count,
  paidCents: count,
  netCents: count,
  refundedCents: count,
  paidAt: z.date(),
  adjustmentIds: z.array(z.string().startsWith("adj_")).optional(),
  affiliateCode: z.string().optional(),
  affiliateUserId: id.optional(),
  commissionCents: count.optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const PAYOUT_METHODS = ["paypal", "wise", "gcash", "mock"] as const
export const PAYOUT_METHOD_STATUSES = [
  "pending_onboarding",
  "active",
  "disabled",
] as const

export type PayoutMethodId = (typeof PAYOUT_METHODS)[number]

/**
 * A linked payout method. Providers hold card and bank numbers; we keep
 * their reference (`providerRef`), a display label (last 4 / masked email)
 * and, where a provider needs it on every payout (PayPal email, GCash
 * number), the value sealed with AES-256-GCM (`sealed`).
 */
export const payoutMethodSchema = z.object({
  userId: id,
  method: z.enum(PAYOUT_METHODS),
  status: z.enum(PAYOUT_METHOD_STATUSES),
  providerRef: z.string().min(1).optional(),
  label: z.string().min(1).max(120),
  last4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  currency: z.string().min(3).max(3).optional(),
  sealed: z.string().min(1).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const PAYOUT_REQUEST_STATUSES = [
  "pending_review",
  "approved",
  "processing",
  "paid",
  "failed",
  "canceled",
] as const

export type PayoutRequestStatus = (typeof PAYOUT_REQUEST_STATUSES)[number]

/**
 * A withdrawal. Funds leave the available balance when it is requested and
 * come back when it fails or is canceled. `idempotencyKey` goes on every
 * provider call.
 */
export const payoutRequestSchema = z.object({
  userId: id,
  amountCents: z.int().positive(),
  currency: z.literal("usd"),
  methodId: id,
  method: z.enum(PAYOUT_METHODS),
  methodLabel: z.string().min(1),
  status: z.enum(PAYOUT_REQUEST_STATUSES),
  idempotencyKey: z.string().min(1),
  providerRef: z.string().min(1).optional(),
  /** Provider-specific progress (Wise: the transfer id before funding). */
  providerStep: z.string().min(1).optional(),
  providerStatus: z.string().optional(),
  failureReason: z.string().max(300).optional(),
  submitAttempts: count,
  /** The first provider call that ended without an answer (decision 13.35). */
  unclearAt: z.date().optional(),
  /** Unclear past the retry budget: never resent, settled by an operator. */
  heldForReview: z.boolean().optional(),
  requestedAt: z.date(),
  reviewedBy: id.optional(),
  reviewedAt: z.date().optional(),
  reviewNote: z.string().max(300).optional(),
  processingAt: z.date().optional(),
  paidAt: z.date().optional(),
  failedAt: z.date().optional(),
  canceledAt: z.date().optional(),
  checkedAt: z.date().optional(),
  updatedAt: z.date(),
})

/** One per affiliate: the lock withdrawals take, so two requests never spend the same funds. */
export const affiliateAccountSchema = z.object({
  _id: id,
  version: count,
  updatedAt: z.date(),
})

export type AffiliateCodeDocument = z.infer<typeof affiliateCodeSchema>
export type AffiliateReferralDocument = z.infer<typeof affiliateReferralSchema>
export type AffiliateEarningDocument = z.infer<typeof affiliateEarningSchema>
export type BillingPaymentDocument = z.infer<typeof billingPaymentSchema>
export type PayoutMethodDocument = z.infer<typeof payoutMethodSchema>
export type PayoutRequestDocument = z.infer<typeof payoutRequestSchema>
export type AffiliateAccountDocument = z.infer<typeof affiliateAccountSchema>

// cast_members (decision 13.78) ----------------------------------------------

const castImageSchema = z.object({
  url: mediaUrlSchema,
  label: z.string().max(CAST_IMAGE_LABEL_MAX),
})

/**
 * One member of a user's Cast library: a character, outfit, location or
 * product with its reference images (the user's own outputs or uploads,
 * checked when added). `traits` and `looks` are a character's only.
 */
export const castMemberSchema = z.object({
  _id: uuidV4,
  userId: id,
  kind: z.enum(CAST_KINDS),
  name: z.string().trim().min(1).max(CAST_NAME_MAX),
  description: z.string().max(CAST_DESCRIPTION_MAX),
  traits: z.record(z.string(), z.string()),
  images: z.array(castImageSchema).max(CAST_MAX_IMAGES),
  looks: z
    .array(
      z.object({
        id: uuidV4,
        name: z.string().trim().min(1).max(CAST_NAME_MAX),
        outfit: z.string().max(LOOK_OUTFIT_MAX),
        outfitId: uuidV4.nullable(),
        images: z.array(castImageSchema).max(MAX_LOOK_IMAGES),
      })
    )
    .max(MAX_LOOKS),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type CastMemberDocument = z.infer<typeof castMemberSchema>

// films (decision 13.79) -------------------------------------------------------

/**
 * A Video Studio film: ordered clips, each a frame and a video made with the
 * user's Cast. Cast ids point at the owner's own members (re-checked when
 * saved); frame and video URLs are the owner's own outputs or uploads.
 */
export const filmSchema = z.object({
  _id: uuidV4,
  userId: id,
  title: z.string().trim().min(1).max(FILM_TITLE_MAX),
  aspect: z.enum(FILM_ASPECTS),
  /** A style pack id (decision 13.80); absent on films made before it. */
  styleId: z.string().max(40).nullable().optional(),
  /** Film audio (decision 13.80); absent on films made before it. */
  voiceId: z.string().max(40).nullable().optional(),
  musicPrompt: z.string().max(MUSIC_PROMPT_MAX).optional(),
  musicUrl: mediaUrlSchema.nullable().optional(),
  /** A brand logo on every frame (decision 13.129). */
  logo: z
    .object({
      url: mediaUrlSchema,
      corner: z.enum(LOGO_CORNERS),
      size: z.number().min(0.08).max(0.3),
      opacity: z.number().min(0.2).max(1),
    })
    .nullable()
    .optional(),
  /** Picture in picture (decision 13.134). */
  pip: z
    .array(
      z.object({
        id: uuidV4,
        url: mediaUrlSchema,
        kind: z.enum(["video", "image"]),
        start: z.number().min(0),
        end: z.number().min(0),
        corner: z.enum(LOGO_CORNERS),
        size: z.number().min(0.2).max(0.6),
        shape: z.enum(["rect", "circle"]),
        sound: z.boolean(),
      })
    )
    .max(MAX_PIPS)
    .optional(),
  clips: z
    .array(
      z.object({
        id: uuidV4,
        scene: z.string().max(CLIP_PROMPT_MAX),
        motion: z.string().max(CLIP_PROMPT_MAX),
        duration: z.number().int().min(MIN_DURATION).max(MAX_DURATION),
        characterId: uuidV4.nullable(),
        lookId: uuidV4.nullable(),
        locationId: uuidV4.nullable(),
        productIds: z.array(uuidV4).max(MAX_CLIP_PRODUCTS),
        continueFromPrevious: z.boolean(),
        frameUrl: mediaUrlSchema.nullable(),
        videoUrl: mediaUrlSchema.nullable(),
        // Narration (decision 13.80); absent on clips made before it.
        narration: z.string().max(NARRATION_MAX).optional(),
        narrationUrl: mediaUrlSchema.nullable().optional(),
        // The clip's cut (decision 13.93); absent on clips made before it.
        trimStart: z.number().min(0).optional(),
        trimEnd: z.number().min(0).nullable().optional(),
        transition: z.enum(TRANSITIONS).optional(),
        speed: z.number().min(0.25).max(4).optional(),
        volume: z.number().min(0).max(2).optional(),
        // A still frame with motion instead of a video (decision 13.95).
        still: z.enum(STILL_MOTIONS).nullable().optional(),
      })
    )
    .max(MAX_CLIPS),
  /** The text track and the audio mix (decision 13.93). */
  texts: z
    .array(
      z.object({
        id: uuidV4,
        text: z.string().min(1).max(TEXT_MAX),
        start: z.number().min(0),
        end: z.number().min(0),
        position: z.enum(TEXT_POSITIONS),
        style: z.enum(TEXT_STYLES),
        animation: z.enum(TEXT_ANIMATIONS).optional(),
        color: z
          .enum(Object.keys(TEXT_COLORS) as [TextColor, ...TextColor[]])
          .optional(),
        font: z
          .enum(Object.keys(TEXT_FONTS) as [TextFont, ...TextFont[]])
          .optional(),
      })
    )
    .max(MAX_TEXTS)
    .optional(),
  audio: z
    .object({
      musicVolume: z.number().min(0).max(1),
      duck: z.boolean(),
      fadeIn: z.number().min(0).max(5).optional(),
      fadeOut: z.number().min(0).max(5).optional(),
    })
    .optional(),
  /** The app a 9:16 film is made for (decision 13.98). */
  platform: z.enum(PLATFORMS).nullable().optional(),
  /** The colour grade (decision 13.97); absent on films made before it. */
  grade: z
    .object({
      brightness: z.number().min(0.5).max(1.5),
      contrast: z.number().min(0.5).max(1.5),
      saturation: z.number().min(0).max(2),
      warmth: z.number().min(-1).max(1),
    })
    .optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type FilmDocument = z.infer<typeof filmSchema>
