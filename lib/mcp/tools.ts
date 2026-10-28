import "server-only"

import { MODELS } from "@/generation/catalog"
import { parseWorkflowSettings } from "@/generation/catalog/parse-settings"
import type { CatalogEntry, Surface } from "@/generation/catalog/types"
import { keySpentThisMonth, type AuthenticatedKey } from "@/lib/api-keys/read"
import { monthStart } from "@/lib/api-keys/rules"
import { BILLING_MESSAGES } from "@/lib/billing/errors"
import { getBalance } from "@/lib/billing/ledger"
import { isModelPriced, priceFor } from "@/lib/billing/price"
import { getPricingTable } from "@/lib/billing/pricing-table"
import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4, type GenerationDocument } from "@/lib/db/schemas"
import { GENERATION_MESSAGES } from "@/lib/generations/messages"
import { toStatusItem } from "@/lib/generations/status"
import { submitForUser, type SubmitDeps } from "@/lib/generations/submit"
import { isModelHidden } from "@/lib/providers/config"
import { UserError } from "@/lib/studio/action-result"
import type { StatusOutput } from "@/lib/studio/generation-status"

import {
  supportsTextOnly,
  textPlane,
  textSettingKeys,
  textSettings,
} from "./models"
import { argumentError, TOOL_ARGS, type ToolName } from "./tool-defs"

/**
 * The MCP tool handlers (decision 13.73). Each one acts as the key's owner
 * and goes through the website's own code: the catalog, the live pricing
 * table, `submitForUser` (validation, owned media, moderation, price,
 * debit, refunds, concurrency and the key's monthly cap) and the same
 * MongoDB reads the studio polls. Another user's generation reads as not
 * found. A UserError becomes a tool result with `isError: true`, so the
 * assistant can read it and adjust; anything else is logged by name only
 * and answered with a neutral message. Prompts and keys are never logged.
 */

export type ToolContext = {
  userId: string
  key: AuthenticatedKey
  /** Tests inject the Higgsfield client here. */
  submitDeps?: SubmitDeps
  now?: Date
}

export type ToolResult = {
  content: { type: "text"; text: string }[]
  structuredContent?: Record<string, unknown>
  isError: boolean
}

const UNEXPECTED =
  "Something went wrong on Artifix's side. Try again in a moment."
const LIBRARY_UNAVAILABLE = "Your Artifix library is unavailable right now."
const SURFACE_ORDER: readonly Surface[] = ["image", "video", "audio"]

function ok(summary: string, structured: Record<string, unknown>): ToolResult {
  return {
    content: [
      {
        type: "text",
        text: `${summary}\n\n${JSON.stringify(structured, null, 2)}`,
      },
    ],
    structuredContent: structured,
    isError: false,
  }
}

export function toolError(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true }
}

/** Runs one tool with already-parsed arguments; never throws. */
export async function callTool(
  name: ToolName,
  rawArgs: unknown,
  ctx: ToolContext
): Promise<ToolResult> {
  const parsed = TOOL_ARGS[name].safeParse(rawArgs ?? {})
  if (!parsed.success) return toolError(argumentError(name, parsed.error))
  try {
    if (!isDatabaseConfigured()) throw new UserError(LIBRARY_UNAVAILABLE)
    switch (name) {
      case "list_models":
        return await listModels(parsed.data as { surface?: Surface })
      case "estimate_cost":
        return await estimateCost(
          parsed.data as {
            model: string
            settings?: Record<string, string | number | boolean>
            prompt?: string
          }
        )
      case "generate":
        return await generate(
          parsed.data as {
            model: string
            prompt: string
            settings?: Record<string, string | number | boolean>
            negative_prompt?: string
          },
          ctx
        )
      case "get_generation":
        return await getGeneration((parsed.data as { id: string }).id, ctx)
      case "list_generations":
        return await listGenerations(
          (parsed.data as { limit?: number }).limit ?? 10,
          ctx
        )
      case "get_balance":
        return await balance(ctx)
    }
  } catch (caught) {
    if (caught instanceof UserError) {
      const code = caught.code ? ` (${caught.code})` : ""
      return toolError(`${caught.message}${code}`)
    }
    console.error("[mcp] tool failed", {
      tool: name,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return toolError(UNEXPECTED)
  }
}

/** A public, visible, priced model that runs from a prompt, or a UserError. */
async function offeredModel(id: string): Promise<CatalogEntry> {
  const entry = MODELS.find((model) => model.id === id)
  const rules = await getPricingTable()
  if (!entry || isModelHidden(entry) || !isModelPriced(entry.id, rules))
    throw new UserError(
      `There is no model "${id.slice(0, 80)}". Call list_models for the ids you can use.`
    )
  return entry
}

async function listModels(args: { surface?: Surface }): Promise<ToolResult> {
  const rules = await getPricingTable()
  const models = MODELS.filter(
    (entry) =>
      (!args.surface || entry.surface === args.surface) &&
      !isModelHidden(entry) &&
      isModelPriced(entry.id, rules) &&
      supportsTextOnly(entry)
  )
    .slice()
    .sort(
      (a, b) =>
        SURFACE_ORDER.indexOf(a.surface) - SURFACE_ORDER.indexOf(b.surface) ||
        (a.order ?? Infinity) - (b.order ?? Infinity) ||
        a.label.localeCompare(b.label)
    )
    .map((entry) => {
      const plane = textPlane(entry, "", {})
      const quote = plane.ok
        ? priceFor(entry, plane.plane.settings, [], rules, {
            workflowId: plane.workflow.id,
          })
        : null
      return {
        id: entry.id,
        name: entry.label,
        surface: entry.surface,
        description: entry.description,
        best_for: entry.bestFor,
        credits_at_defaults: quote?.credits ?? null,
        ...(quote?.upTo ? { price_is_maximum: true } : {}),
        settings: textSettings(entry),
      }
    })
  const counts = SURFACE_ORDER.map(
    (surface) =>
      `${models.filter((model) => model.surface === surface).length} ${surface}`
  ).join(", ")
  return ok(
    `${models.length} models run from a prompt (${counts}). Pass a model's id and settings (by key) to estimate_cost or generate.`,
    { models }
  )
}

async function estimateCost(args: {
  model: string
  settings?: Record<string, string | number | boolean>
  prompt?: string
}): Promise<ToolResult> {
  const entry = await offeredModel(args.model)
  const plane = textPlane(entry, args.prompt ?? "", args.settings ?? {})
  if (!plane.ok) throw new UserError(plane.error)
  let settings: Record<string, unknown>
  try {
    settings = parseWorkflowSettings(
      entry,
      plane.workflow,
      plane.plane.settings,
      "strict"
    )
  } catch (caught) {
    throw new UserError(
      caught instanceof Error ? caught.message : GENERATION_MESSAGES.invalid
    )
  }
  const rules = await getPricingTable()
  const quote = priceFor(entry, settings, [], rules, {
    workflowId: plane.workflow.id,
    ...(args.prompt !== undefined
      ? { textLength: args.prompt.trim().length }
      : {}),
  })
  if (!quote) throw new UserError(BILLING_MESSAGES.priceUnavailable)
  const from = quote.missingDurations > 0
  const upTo = quote.upTo === true
  return ok(
    `${entry.label}: ${from ? "from " : upTo ? "up to " : ""}${quote.credits} credits.${upTo ? " The unused part is refunded when the run finishes." : ""}`,
    {
      model: entry.id,
      credits: quote.credits,
      from,
      up_to: upTo,
      settings,
    }
  )
}

async function generate(
  args: {
    model: string
    prompt: string
    settings?: Record<string, string | number | boolean>
    negative_prompt?: string
  },
  ctx: ToolContext
): Promise<ToolResult> {
  const entry = await offeredModel(args.model)
  const settings: Record<string, unknown> = { ...(args.settings ?? {}) }
  const negative = args.negative_prompt?.trim()
  if (negative) {
    if (!textSettingKeys(entry).has("negativePrompt"))
      throw new UserError(
        `${entry.label} has no negative prompt. Leave negative_prompt out.`
      )
    settings.negativePrompt = negative
  }
  if (!args.prompt.trim())
    throw new UserError("Write a prompt that says what to generate.")
  const plane = textPlane(entry, args.prompt, settings)
  if (!plane.ok) throw new UserError(plane.error)
  const submitted = await submitForUser(
    ctx.userId,
    plane.plane,
    {},
    ctx.submitDeps ?? {},
    {
      apiKey: {
        id: ctx.key.keyId,
        monthlyCreditCap: ctx.key.monthlyCreditCap,
      },
    }
  )
  const { generations } = await getCollections()
  const doc = await generations.findOne(
    { _id: submitted.generationId, userId: ctx.userId },
    { projection: { cost: 1, status: 1, error: 1 } }
  )
  const status = doc?.status ?? submitted.status
  return ok(
    `Started ${entry.label} generation ${submitted.generationId} (${doc?.cost ?? 0} credits charged). It runs in the background: call get_generation with this id every 10-20 seconds until its status is completed, then share the result URL.`,
    {
      generation_id: submitted.generationId,
      model: entry.id,
      status,
      credits_charged: doc?.cost ?? 0,
      created_at: new Date(submitted.createdAt).toISOString(),
      next: "get_generation",
    }
  )
}

type GenerationRow = Pick<
  GenerationDocument,
  | "_id"
  | "modelId"
  | "surface"
  | "status"
  | "outputs"
  | "error"
  | "createdAt"
  | "finishedAt"
  | "cost"
  | "hfCompletedAt"
>

const ROW_PROJECTION = {
  modelId: 1,
  surface: 1,
  status: 1,
  outputs: 1,
  error: 1,
  createdAt: 1,
  finishedAt: 1,
  cost: 1,
  hfCompletedAt: 1,
} as const

function toRow(doc: GenerationRow): Record<string, unknown> {
  const item = toStatusItem(doc)
  const model = MODELS.find((entry) => entry.id === doc.modelId)
  return {
    id: doc._id,
    model: doc.modelId,
    ...(model ? { model_name: model.label } : {}),
    surface: doc.surface,
    status: item.status,
    ...(item.phase ? { phase: item.phase } : {}),
    created_at: doc.createdAt.toISOString(),
    ...(doc.finishedAt ? { finished_at: doc.finishedAt.toISOString() } : {}),
    credits_charged: doc.cost,
    ...(item.error ? { error: item.error } : {}),
    outputs: item.outputs.map((output: StatusOutput) => ({ ...output })),
  }
}

async function getGeneration(
  id: string,
  ctx: ToolContext
): Promise<ToolResult> {
  if (!uuidV4.safeParse(id).success)
    throw new UserError(GENERATION_MESSAGES.notFound)
  const { generations } = await getCollections()
  const doc = await generations.findOne(
    { _id: id, userId: ctx.userId, deletedAt: { $exists: false } },
    { projection: ROW_PROJECTION }
  )
  if (!doc) throw new UserError(GENERATION_MESSAGES.notFound)
  const row = toRow(doc as GenerationRow)
  const summary =
    doc.status === "completed"
      ? `Completed. Result: ${
          toStatusItem(doc)
            .outputs.map((output) => output.url)
            .join(", ") || "(no media available)"
        }`
      : doc.status === "failed" ||
          doc.status === "nsfw" ||
          doc.status === "canceled"
        ? `Did not complete (${doc.status}): ${doc.error ?? GENERATION_MESSAGES.failed}`
        : `Still running (${doc.status}). Check again in 10-20 seconds.`
  return ok(summary, row)
}

async function listGenerations(
  limit: number,
  ctx: ToolContext
): Promise<ToolResult> {
  const { generations } = await getCollections()
  const docs = await generations
    .find(
      { userId: ctx.userId, deletedAt: { $exists: false } },
      { projection: ROW_PROJECTION }
    )
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .toArray()
  const rows = docs.map((doc) => toRow(doc as GenerationRow))
  return ok(
    rows.length
      ? `The ${rows.length} most recent generation${rows.length === 1 ? "" : "s"}, newest first.`
      : "No generations yet.",
    { generations: rows }
  )
}

async function balance(ctx: ToolContext): Promise<ToolResult> {
  const credits = await getBalance(ctx.userId)
  if (!credits) throw new UserError(GENERATION_MESSAGES.accountMissing)
  const now = ctx.now ?? new Date()
  const cap = ctx.key.monthlyCreditCap
  let keyInfo: Record<string, unknown> = { monthly_credit_cap: null }
  let capNote = ""
  if (cap !== null) {
    const { generations } = await getCollections()
    const spent = await keySpentThisMonth(
      generations,
      ctx.userId,
      ctx.key.keyId,
      { now }
    )
    const remaining = Math.max(0, cap - spent)
    keyInfo = {
      monthly_credit_cap: cap,
      spent_this_month: spent,
      remaining_this_month: remaining,
      month_started: monthStart(now).toISOString(),
    }
    capNote = ` This key may spend ${remaining} more credits this month (cap ${cap}).`
  }
  return ok(
    `${credits.total} credits available (${credits.subscription} plan, ${credits.topup} top-up).${capNote}`,
    {
      credits: {
        total: credits.total,
        plan: credits.subscription,
        top_up: credits.topup,
      },
      api_key: keyInfo,
    }
  )
}
