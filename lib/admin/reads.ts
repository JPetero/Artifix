import "server-only"

import { ObjectId, type Filter } from "mongodb"

import { MODELS } from "@/generation/catalog"
import { listLedgerEntries } from "@/lib/billing/ledger"
import { ledgerEntryLabel } from "@/lib/billing/ledger-labels"
import type { PricingRules } from "@/lib/billing/price"
import { getCollections } from "@/lib/db/collections"
import {
  GENERATION_STATUSES,
  modelPricingSchema,
  type CreditBucket,
  type GenerationDocument,
  type GenerationStatus,
  type LedgerReason,
  type ModelPricingDocument,
  type PresetDocument,
  type PricingRuleInput,
} from "@/lib/db/schemas"
import { displayDomain } from "@/lib/link-pages/validate"
import { validatePreset } from "@/lib/presets/validate"

import { promptPreview, summarizeRule } from "./format"
import type { GenerationFilter } from "./inputs"
import {
  fromPriceOf,
  pricingConversion,
  priceRulesOf,
  seedDocFor,
  settingKeysOf,
} from "./pricing"

/**
 * Server reads for the /admin pages (brief §9). Callers check the admin
 * role first (lib/admin/page-guard.ts). Results are plain, serializable
 * shapes; prompts only ever leave as a short preview.
 */

const HEX_ID = /^[0-9a-f]{24}$/

function startOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  )
}

function iso(date: Date | undefined | null): string | null {
  return date ? date.toISOString() : null
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// overview -------------------------------------------------------------------

export type AdminOverview = {
  users: number
  since: string
  generationsToday: Record<GenerationStatus, number>
  generationsTodayTotal: number
  openReports: number
  /** Sum of `listCost` of today's admin-waived runs, in credits. */
  waivedListCostToday: number
  waivedRunsToday: number
  flaggedAccounts: number
}

export async function getAdminOverview(
  now = new Date()
): Promise<AdminOverview> {
  const { users, generations, reports } = await getCollections()
  const since = startOfUtcDay(now)
  const [userCount, byStatus, waived, openReports, flagged] = await Promise.all(
    [
      users.countDocuments({}),
      generations
        .aggregate<{ _id: GenerationStatus; n: number }>([
          { $match: { createdAt: { $gte: since } } },
          { $group: { _id: "$status", n: { $sum: 1 } } },
        ])
        .toArray(),
      generations
        .aggregate<{ total: number; runs: number }>([
          { $match: { createdAt: { $gte: since }, chargeWaived: "admin" } },
          {
            $group: {
              _id: null,
              total: { $sum: { $ifNull: ["$listCost", 0] } },
              runs: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      reports.countDocuments({ resolvedAt: { $exists: false } }),
      users.countDocuments({ billingReview: { $exists: true } }),
    ]
  )
  const generationsToday = Object.fromEntries(
    GENERATION_STATUSES.map((status) => [status, 0])
  ) as Record<GenerationStatus, number>
  for (const row of byStatus)
    if (row._id in generationsToday) generationsToday[row._id] = row.n
  return {
    users: userCount,
    since: since.toISOString(),
    generationsToday,
    generationsTodayTotal: byStatus.reduce((sum, row) => sum + row.n, 0),
    openReports,
    waivedListCostToday: waived[0]?.total ?? 0,
    waivedRunsToday: waived[0]?.runs ?? 0,
    flaggedAccounts: flagged,
  }
}

// users ----------------------------------------------------------------------

export type AdminUserRow = {
  id: string
  email: string
  role: "user" | "admin" | "support"
  plan: string
  credits: { subscription: number; topup: number }
  createdAt: string | null
  flagged: boolean
}

const USER_PROJECTION = {
  email: 1,
  role: 1,
  plan: 1,
  credits: 1,
  createdAt: 1,
  billingReview: 1,
} as const

type UserRow = {
  _id: ObjectId
  email: string
  role?: string
  plan?: string
  credits?: { subscription?: number; topup?: number }
  createdAt?: Date
  billingReview?: unknown
}

function userRow(user: UserRow): AdminUserRow {
  return {
    id: user._id.toHexString(),
    email: user.email,
    role: user.role === "admin" ? "admin" : "user",
    plan: user.plan ?? "free",
    credits: {
      subscription: user.credits?.subscription ?? 0,
      topup: user.credits?.topup ?? 0,
    },
    createdAt: iso(user.createdAt),
    flagged: Boolean(user.billingReview),
  }
}

/**
 * Users by id (24 hex) or email prefix. Auth.js stores addresses
 * lower-cased, so the query is lower-cased and matched as an anchored
 * prefix, which walks the unique email index. Empty: the newest accounts.
 */
export async function searchUsers(
  options: { q?: string; flagged?: boolean; limit?: number } = {}
): Promise<AdminUserRow[]> {
  const { users } = await getCollections()
  const q = options.q?.trim().toLowerCase() ?? ""
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100)
  const filter: Record<string, unknown> = {}
  if (HEX_ID.test(q)) filter._id = new ObjectId(q)
  else if (q) filter.email = { $regex: `^${escapeRegex(q)}` }
  if (options.flagged) filter.billingReview = { $exists: true }
  const docs = await users
    .find(filter, { projection: USER_PROJECTION })
    .sort(q && !HEX_ID.test(q) ? { email: 1 } : { _id: -1 })
    .limit(limit)
    .toArray()
  return docs.map((doc) => userRow(doc as UserRow))
}

export type AdminUserDetail = AdminUserRow & {
  adminSource: string | null
  subscription: {
    status: string
    plan: string
    interval: string
    cancelAtPeriodEnd: boolean
  } | null
  planRenewsAt: string | null
  billingReview: {
    reason: string
    shortfall: number
    flaggedAt: string
  } | null
  generations: number
}

export async function getAdminUser(
  id: string
): Promise<AdminUserDetail | null> {
  if (!HEX_ID.test(id)) return null
  const { users, generations } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(id) },
    {
      projection: {
        ...USER_PROJECTION,
        adminSource: 1,
        subscription: 1,
        planRenewsAt: 1,
      },
    }
  )
  if (!user) return null
  const count = await generations.countDocuments({ userId: id })
  return {
    ...userRow(user as UserRow),
    adminSource: user.adminSource ?? null,
    subscription: user.subscription
      ? {
          status: user.subscription.status,
          plan: user.subscription.plan,
          interval: user.subscription.interval,
          cancelAtPeriodEnd: user.subscription.cancelAtPeriodEnd,
        }
      : null,
    planRenewsAt: iso(user.planRenewsAt),
    billingReview: user.billingReview
      ? {
          reason: user.billingReview.reason,
          shortfall: user.billingReview.shortfall,
          flaggedAt: user.billingReview.flaggedAt.toISOString(),
        }
      : null,
    generations: count,
  }
}

export type AdminLedgerRow = {
  id: string
  at: string
  label: string
  reason: LedgerReason
  bucket: CreditBucket
  delta: number
  balanceAfter: number
  ref: string
  note: string | null
  adminId: string | null
}

/** The user's ledger for admins: every field, newest first, 25 a page. */
export async function getAdminLedger(
  userId: string,
  cursor: string | null
): Promise<{ rows: AdminLedgerRow[]; nextCursor: string | null }> {
  const page = await listLedgerEntries(userId, { cursor, limit: 25 })
  return {
    rows: page.entries.map((entry) => ({
      id: entry._id.toHexString(),
      at: entry.createdAt.toISOString(),
      label: ledgerEntryLabel(entry),
      reason: entry.reason,
      bucket: entry.bucket,
      delta: entry.delta,
      balanceAfter: entry.balanceAfter,
      ref: `${entry.refType}:${entry.refId}`,
      note: entry.note ?? null,
      adminId: entry.adminId ?? null,
    })),
    nextCursor: page.nextCursor,
  }
}

// generations ----------------------------------------------------------------

export type AdminGenerationRow = {
  id: string
  createdAt: string
  userId: string
  userEmail: string | null
  modelId: string
  modelLabel: string
  surface: string
  status: GenerationStatus
  cost: number
  listCost: number | null
  waived: boolean
  error: string | null
  /** Submit → finished (or → now while running), in ms. */
  runMs: number | null
  /** Submit → Higgsfield reported completed, in ms. */
  platformMs: number | null
  isPublic: boolean
  deleted: boolean
  promptPreview: string
}

export type AdminGenerationPage = {
  rows: AdminGenerationRow[]
  nextCursor: string | null
  /** The user filter matched no account. */
  unknownUser: boolean
}

const GENERATION_PAGE = 30

function modelLabel(id: string): string {
  return MODELS.find((entry) => entry.id === id)?.label ?? id
}

/** Resolves the user filter: a 24-hex id, or an exact (lower-cased) email. */
async function userIdFor(query: string): Promise<string | null> {
  const q = query.trim().toLowerCase()
  if (HEX_ID.test(q)) return q
  const { users } = await getCollections()
  const user = await users.findOne({ email: q }, { projection: { _id: 1 } })
  return user ? user._id.toHexString() : null
}

/**
 * Generations newest first, filtered by status, model and user, 30 a page
 * (`createdAt.id` cursors). Prompts leave as an 80-character preview.
 */
export async function listAdminGenerations(
  filter: GenerationFilter,
  now = new Date()
): Promise<AdminGenerationPage> {
  const { generations, users } = await getCollections()
  const query: Filter<GenerationDocument> = {}
  if (filter.status) query.status = filter.status
  if (filter.model) query.modelId = filter.model
  if (filter.user) {
    const userId = await userIdFor(filter.user)
    if (!userId) return { rows: [], nextCursor: null, unknownUser: true }
    query.userId = userId
  }
  const match = filter.cursor?.match(/^(\d{1,15})\.([0-9a-f-]{36})$/)
  if (match) {
    const at = new Date(Number(match[1]))
    query.$or = [
      { createdAt: { $lt: at } },
      { createdAt: at, _id: { $lt: match[2]! } },
    ]
  }
  const docs = await generations
    .find(query, {
      projection: {
        userId: 1,
        modelId: 1,
        surface: 1,
        status: 1,
        cost: 1,
        listCost: 1,
        chargeWaived: 1,
        error: 1,
        createdAt: 1,
        finishedAt: 1,
        hfCompletedAt: 1,
        isPublic: 1,
        deletedAt: 1,
        prompt: 1,
      },
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(GENERATION_PAGE + 1)
    .toArray()
  const page = docs.slice(0, GENERATION_PAGE)
  const ids = [...new Set(page.map((doc) => doc.userId))].filter((id) =>
    HEX_ID.test(id)
  )
  const owners = await users
    .find(
      { _id: { $in: ids.map((id) => new ObjectId(id)) } },
      { projection: { email: 1 } }
    )
    .toArray()
  const emails = new Map(owners.map((u) => [u._id.toHexString(), u.email]))
  const last = page.at(-1)
  return {
    rows: page.map((doc) => {
      const start = doc.createdAt.getTime()
      const end = doc.finishedAt?.getTime()
      return {
        id: doc._id,
        createdAt: doc.createdAt.toISOString(),
        userId: doc.userId,
        userEmail: emails.get(doc.userId) ?? null,
        modelId: doc.modelId,
        modelLabel: modelLabel(doc.modelId),
        surface: doc.surface,
        status: doc.status,
        cost: doc.cost ?? 0,
        listCost: doc.listCost ?? null,
        waived: doc.chargeWaived === "admin",
        error: doc.error ? promptPreview(doc.error, 160) : null,
        runMs: end ? end - start : now.getTime() - start,
        platformMs: doc.hfCompletedAt
          ? doc.hfCompletedAt.getTime() - start
          : null,
        isPublic: doc.isPublic,
        deleted: Boolean(doc.deletedAt),
        promptPreview: promptPreview(doc.prompt ?? "", 80),
      }
    }),
    nextCursor:
      docs.length > GENERATION_PAGE && last
        ? `${last.createdAt.getTime()}.${last._id}`
        : null,
    unknownUser: false,
  }
}

// models -----------------------------------------------------------------------

export type AdminModelRow = {
  id: string
  label: string
  surface: string
  workflows: number
  /** False when model_pricing has no (valid) document: the model is hidden. */
  priced: boolean
  enabled: boolean
  ruleSummary: string | null
  source: string | null
  from: { credits: number; usd: number } | null
  overriddenAt: string | null
}

async function pricingDocs(): Promise<Map<string, ModelPricingDocument>> {
  const { modelPricing } = await getCollections()
  const raws = await modelPricing.find({}, { projection: { _id: 0 } }).toArray()
  const out = new Map<string, ModelPricingDocument>()
  for (const raw of raws) {
    const parsed = modelPricingSchema.safeParse(raw)
    if (parsed.success) out.set(parsed.data.modelId, parsed.data)
  }
  return out
}

/** Every catalog entry with its pricing state, read fresh (not from the cache). */
export async function listAdminModels(): Promise<AdminModelRow[]> {
  const docs = await pricingDocs()
  return MODELS.map((entry) => {
    const doc = docs.get(entry.id)
    const workflowRules = doc
      ? entry.workflows.map((w) => doc.workflows?.[w.id] ?? doc.rule)
      : []
    const types = new Set(workflowRules.map((rule) => rule.type))
    return {
      id: entry.id,
      label: entry.label,
      surface: entry.surface,
      workflows: entry.workflows.length,
      priced: Boolean(doc),
      enabled: doc?.enabled ?? false,
      ruleSummary: doc
        ? types.size > 1
          ? `${types.size} rule types across ${entry.workflows.length} workflows`
          : summarizeRule(workflowRules[0] ?? doc.rule)
        : null,
      source: doc?.source ?? null,
      from: doc ? fromPriceOf(entry, doc) : null,
      overriddenAt: iso(doc?.overriddenAt),
    }
  })
}

export type AdminWorkflowPricing = {
  id: string
  label: string
  path: string
  /** True when the workflow has its own rule; false: it uses the default. */
  own: boolean
  rule: PricingRuleInput
  summary: string
}

export type AdminModelDetail = {
  id: string
  label: string
  surface: string
  enabled: boolean
  priced: boolean
  source: string | null
  notes: string[]
  overriddenAt: string | null
  overriddenBy: string | null
  from: { credits: number; usd: number } | null
  seedFrom: { credits: number; usd: number } | null
  seedEnabled: boolean
  defaultRule: PricingRuleInput
  defaultSummary: string
  workflows: AdminWorkflowPricing[]
  settingKeys: string[]
  roles: string[]
}

export async function getAdminModel(
  id: string
): Promise<AdminModelDetail | null> {
  const entry = MODELS.find((item) => item.id === id)
  if (!entry) return null
  const docs = await pricingDocs()
  const seed = modelPricingSchema.parse({
    ...seedDocFor(entry),
    updatedAt: new Date(0),
  })
  const doc = docs.get(entry.id)
  const current = doc ?? seed
  return {
    id: entry.id,
    label: entry.label,
    surface: entry.surface,
    enabled: doc?.enabled ?? false,
    priced: Boolean(doc),
    source: doc?.source ?? null,
    notes: current.notes ?? [],
    overriddenAt: iso(doc?.overriddenAt),
    overriddenBy: doc?.overriddenBy ?? null,
    from: doc ? fromPriceOf(entry, doc) : null,
    seedFrom: fromPriceOf(entry, seed),
    seedEnabled: seed.enabled,
    defaultRule: current.rule,
    defaultSummary: summarizeRule(current.rule),
    workflows: entry.workflows.map((workflow) => {
      const own = current.workflows?.[workflow.id]
      const rule = own ?? current.rule
      return {
        id: workflow.id,
        label: workflow.label ?? workflow.id,
        path: workflow.path,
        own: Boolean(own),
        rule,
        summary: summarizeRule(rule),
      }
    }),
    settingKeys: settingKeysOf(entry),
    roles: Object.keys(entry.roles),
  }
}

/** The rules priceFor would see right now, read fresh from model_pricing. */
export async function freshPricingRules(): Promise<PricingRules> {
  const docs = await pricingDocs()
  return {
    ...pricingConversion(),
    models: Object.fromEntries(
      [...docs.values()].map((doc) => [doc.modelId, priceRulesOf(doc)])
    ),
  }
}

// presets --------------------------------------------------------------------

export type AdminPresetRow = {
  slug: string
  title: string
  category: string
  surface: string
  modelId: string
  modelLabel: string
  order: number
  active: boolean
  /** Why the preset is hidden from Effects (validatePreset), or null. */
  problem: string | null
}

function presetProblem(doc: PresetDocument): string | null {
  try {
    validatePreset(doc)
    return null
  } catch (caught) {
    return caught instanceof Error ? caught.message : "Invalid preset."
  }
}

export async function listAdminPresets(): Promise<AdminPresetRow[]> {
  const { presets } = await getCollections()
  const docs = await presets
    .find({}, { projection: { _id: 0 } })
    .sort({ order: 1, slug: 1 })
    .limit(500)
    .toArray()
  return docs.map((doc) => ({
    slug: doc.slug,
    title: doc.title,
    category: doc.category,
    surface: doc.surface,
    modelId: doc.modelId,
    modelLabel: modelLabel(doc.modelId),
    order: doc.order,
    active: doc.active,
    problem: presetProblem(doc),
  }))
}

export type AdminPresetFormValues = {
  slug: string
  title: string
  category: string
  surface: "image" | "video" | "audio"
  modelId: string
  promptTemplate: string
  subjectHint: string
  description: string
  inputMode: string
  settingsJson: string
  inputsJson: string
  coverUrl: string
  order: number
  active: boolean
  problem: string | null
}

export async function getAdminPreset(
  slug: string
): Promise<AdminPresetFormValues | null> {
  const { presets } = await getCollections()
  const doc = await presets.findOne({ slug }, { projection: { _id: 0 } })
  if (!doc) return null
  return {
    slug: doc.slug,
    title: doc.title,
    category: doc.category,
    surface: doc.surface,
    modelId: doc.modelId,
    promptTemplate: doc.promptTemplate,
    subjectHint: doc.subjectHint ?? "",
    description: doc.description ?? "",
    inputMode: doc.inputMode ?? "",
    settingsJson: JSON.stringify(doc.settings ?? {}, null, 2),
    inputsJson: JSON.stringify(doc.inputs ?? [], null, 2),
    coverUrl: doc.coverUrl,
    order: doc.order,
    active: doc.active,
    problem: presetProblem(doc),
  }
}

// moderation -----------------------------------------------------------------

export type AdminReportGroup = {
  generationId: string
  count: number
  reasons: { reason: string; count: number }[]
  notes: string[]
  firstAt: string
  lastAt: string
  ownerId: string | null
  ownerEmail: string | null
  /** Null when the generation no longer exists. */
  generation: {
    surface: string
    status: string
    isPublic: boolean
    deleted: boolean
    modelLabel: string
    promptPreview: string
    media: { kind: "image" | "video" | "audio"; url: string } | null
  } | null
}

const REPORT_GROUPS = 50

/** Open reports grouped by generation, most recently reported first. */
export async function listReportGroups(): Promise<AdminReportGroup[]> {
  const { reports, generations, users } = await getCollections()
  const groups = await reports
    .aggregate<{
      _id: string
      count: number
      reasons: string[]
      notes: (string | null)[]
      firstAt: Date
      lastAt: Date
      ownerId: string | null
    }>([
      { $match: { resolvedAt: { $exists: false } } },
      {
        $group: {
          _id: "$generationId",
          count: { $sum: 1 },
          reasons: { $push: "$reason" },
          notes: { $push: { $ifNull: ["$note", null] } },
          firstAt: { $min: "$createdAt" },
          lastAt: { $max: { $ifNull: ["$updatedAt", "$createdAt"] } },
          ownerId: { $first: "$ownerId" },
        },
      },
      { $sort: { lastAt: -1 } },
      { $limit: REPORT_GROUPS },
    ])
    .toArray()
  const docs = await generations
    .find(
      { _id: { $in: groups.map((group) => group._id) } },
      {
        projection: {
          userId: 1,
          surface: 1,
          status: 1,
          isPublic: 1,
          deletedAt: 1,
          modelId: 1,
          prompt: 1,
          outputs: 1,
        },
      }
    )
    .toArray()
  const byId = new Map(docs.map((doc) => [doc._id, doc]))
  const ownerIds = [
    ...new Set(
      groups
        .map((group) => group.ownerId ?? byId.get(group._id)?.userId ?? null)
        .filter((id): id is string => Boolean(id && HEX_ID.test(id)))
    ),
  ]
  const owners = await users
    .find(
      { _id: { $in: ownerIds.map((id) => new ObjectId(id)) } },
      { projection: { email: 1 } }
    )
    .toArray()
  const emails = new Map(owners.map((u) => [u._id.toHexString(), u.email]))
  return groups.map((group) => {
    const doc = byId.get(group._id)
    const ownerId = group.ownerId ?? doc?.userId ?? null
    const counts = new Map<string, number>()
    for (const reason of group.reasons)
      counts.set(reason, (counts.get(reason) ?? 0) + 1)
    const output = doc?.outputs.find((item) => !item.unavailable)
    return {
      generationId: group._id,
      count: group.count,
      reasons: [...counts].map(([reason, count]) => ({ reason, count })),
      notes: group.notes.filter((note): note is string => Boolean(note)),
      firstAt: group.firstAt.toISOString(),
      lastAt: group.lastAt.toISOString(),
      ownerId,
      ownerEmail: ownerId ? (emails.get(ownerId) ?? null) : null,
      generation: doc
        ? {
            surface: doc.surface,
            status: doc.status,
            isPublic: doc.isPublic,
            deleted: Boolean(doc.deletedAt),
            modelLabel: modelLabel(doc.modelId),
            promptPreview: promptPreview(doc.prompt ?? "", 120),
            media: output ? { kind: output.kind, url: output.url } : null,
          }
        : null,
    }
  })
}

// link pages -------------------------------------------------------------------

export type AdminLinkPageRow = {
  id: string
  slug: string
  displayName: string
  buttonCount: number
  /** The buttons' domains, so staff see where a page sends people. */
  domains: string[]
  adult: boolean
  aiCharacter: boolean
  disabled: boolean
  ownerId: string
  ownerEmail: string | null
  createdAt: string
  updatedAt: string
}

const LINK_PAGE_ROWS = 100

/**
 * Link pages newest first (decision 13.64), optionally only disabled ones
 * or one address (exact slug).
 */
export async function listAdminLinkPages(
  filter: { disabledOnly?: boolean; slug?: string } = {}
): Promise<AdminLinkPageRow[]> {
  const { linkPages, users } = await getCollections()
  const docs = await linkPages
    .find({
      ...(filter.disabledOnly ? { disabled: true } : {}),
      ...(filter.slug ? { slug: filter.slug } : {}),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(LINK_PAGE_ROWS)
    .toArray()
  const ownerIds = [
    ...new Set(docs.map((doc) => doc.userId).filter((id) => HEX_ID.test(id))),
  ]
  const owners = await users
    .find(
      { _id: { $in: ownerIds.map((id) => new ObjectId(id)) } },
      { projection: { email: 1 } }
    )
    .toArray()
  const emails = new Map(owners.map((u) => [u._id.toHexString(), u.email]))
  return docs.map((doc) => ({
    id: doc._id,
    slug: doc.slug,
    displayName: doc.displayName,
    buttonCount: doc.buttons.length,
    domains: [
      ...new Set(
        doc.buttons
          .map((button) => displayDomain(button.url))
          .filter((domain): domain is string => Boolean(domain))
      ),
    ],
    adult: doc.adult,
    aiCharacter: doc.aiCharacter,
    disabled: doc.disabled === true,
    ownerId: doc.userId,
    ownerEmail: emails.get(doc.userId) ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  }))
}
