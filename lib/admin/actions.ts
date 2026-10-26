"use server"

import { revalidatePath } from "next/cache"
import type { z } from "zod"

import { adjustCredits, LedgerError } from "@/lib/billing/ledger"
import { adminUnpublish, resolveReports } from "@/lib/community/publish"
import { getCollections } from "@/lib/db/collections"
import { setMatureGrant } from "@/lib/mature/status"
import {
  settingsSchema,
  presetInputSchema,
  type PresetDocument,
} from "@/lib/db/schemas"
import { validatePreset } from "@/lib/presets/validate"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { isDuplicateKeyError, runAction } from "@/lib/studio/server-db"

import { requireAdminWrite, requireSupportWrite } from "./guard"
import {
  adjustCreditsInput,
  linkPageDisableInput,
  matureGrantInput,
  moderationInput,
  modelIdInput,
  modelOverrideInput,
  modelToggleInput,
  presetFormInput,
  presetSlugInput,
} from "./inputs"
import {
  catalogEntry,
  fromPriceOf,
  overrideModelRule,
  resetModelPricing,
  setModelEnabled,
} from "./pricing"

/**
 * The /admin server actions (brief §9 "/admin (role admin)"). Each one
 * checks the admin role on the server first (requireAdmin: a member or a
 * signed-out caller gets "Not found.", the same as a missing page), then
 * validates its input with zod, then writes. Results are values, never
 * throws (lib/studio/action-result.ts). Admin writes are rate limited per
 * admin and logged by id only.
 */

type Result<T> = Promise<ActionResult<T>>

/** Validates action input; the message names the field, never echoes it. */
function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = issue?.path.join(".")
    throw new UserError(
      field ? `Invalid ${field}: ${issue?.message}.` : "Invalid request."
    )
  }
  return result.data
}

function audit(action: string, adminId: string, target: string): void {
  console.info(`[admin] ${action}`, { adminId, target })
}

/** Drops the pricing caches besides the server's own (pricing.ts already did). */
function revalidatePricing(): void {
  try {
    revalidatePath("/api/pricing")
  } catch {
    // Outside a request (scripts, tests) there is nothing to revalidate.
  }
}

// credits --------------------------------------------------------------------

const LEDGER_MESSAGES: Record<string, string> = {
  INSUFFICIENT_CREDITS:
    "That would take the bucket below zero. Remove at most its balance.",
  USER_NOT_FOUND: "User not found.",
  IDEMPOTENCY_CONFLICT:
    "This form was already submitted with other values. Reload the page and try again.",
  INVALID_ENTRY: "Invalid adjustment.",
}

/**
 * One `admin_adjust` ledger entry with a note. Idempotent by `refId`, which
 * the form gets when it renders: submitting the same form twice moves the
 * balance once and answers `created: false` the second time.
 */
export async function adjustUserCredits(
  data: unknown
): Result<{ created: boolean; balanceAfter: number }> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(adjustCreditsInput, data)
    try {
      const { entry, created } = await adjustCredits({
        ...input,
        adminId: admin.id,
      })
      if (created) audit("credits adjusted", admin.id, input.userId)
      return { created, balanceAfter: entry.balanceAfter }
    } catch (caught) {
      if (caught instanceof LedgerError)
        throw new UserError(
          LEDGER_MESSAGES[caught.code] ?? "Invalid request.",
          {
            code: caught.code,
          }
        )
      throw caught
    }
  })
}

// mature content -----------------------------------------------------------------

/**
 * Grants, blocks or resets one user's mature content permission
 * (decision 13.31). "auto" returns them to the usage rule. Answers the
 * resulting eligibility.
 */
export async function setUserMatureGrant(
  data: unknown
): Result<{ eligible: boolean; grant: string }> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(matureGrantInput, data)
    const status = await setMatureGrant(input.userId, input.grant, admin.id)
    audit(`mature ${input.grant}`, admin.id, input.userId)
    return { eligible: status.eligible, grant: status.grant }
  })
}

// models -----------------------------------------------------------------------

/** Shows or hides a model (model_pricing.enabled), as an owner override. */
export async function setModelEnabledAction(
  data: unknown
): Result<{ enabled: boolean }> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(modelToggleInput, data)
    const doc = await setModelEnabled(input.modelId, input.enabled, admin.id)
    revalidatePricing()
    audit(
      input.enabled ? "model enabled" : "model disabled",
      admin.id,
      input.modelId
    )
    return { enabled: doc.enabled }
  })
}

/**
 * Replaces the default price rule or one workflow's, validated with the
 * `model_pricing` schema. Answers the model's new "from" price.
 */
export async function overrideModelPrice(
  data: unknown
): Result<{ from: { credits: number; usd: number } | null }> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(modelOverrideInput, data)
    const doc = await overrideModelRule(
      input.modelId,
      input.workflowId,
      input.rule,
      admin.id
    )
    revalidatePricing()
    audit(
      "price overridden",
      admin.id,
      `${input.modelId}:${input.workflowId ?? "default"}`
    )
    return { from: fromPriceOf(catalogEntry(input.modelId), doc) }
  })
}

/** Rewrites the model's pricing from the seed snapshot; the override marker goes. */
export async function resetModelPrice(
  data: unknown
): Result<{ enabled: boolean }> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(modelIdInput, data)
    const doc = await resetModelPricing(input.modelId)
    revalidatePricing()
    audit("price reset to seed", admin.id, input.modelId)
    return { enabled: doc.enabled }
  })
}

// presets ----------------------------------------------------------------------

function parseJson(text: string, field: string): unknown {
  try {
    return JSON.parse(text.trim() || (field === "settings" ? "{}" : "[]"))
  } catch {
    throw new UserError(`The ${field} JSON does not parse.`)
  }
}

/**
 * Creates (`originalSlug` null) or updates a preset. The document is
 * assembled from the form, then checked by validatePreset() against the
 * catalog before anything is written.
 */
export async function savePreset(data: unknown): Result<{ slug: string }> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const input = parse(presetFormInput, data)
    const settings = settingsSchema.safeParse(
      parseJson(input.settingsJson, "settings")
    )
    if (!settings.success)
      throw new UserError(
        "Settings must be a JSON object of strings, numbers and booleans."
      )
    const inputs = presetInputSchema
      .array()
      .max(6)
      .safeParse(parseJson(input.inputsJson, "inputs"))
    if (!inputs.success)
      throw new UserError(
        "Inputs must be a JSON array of { role, kind, label, required, hint? }."
      )
    const candidate: PresetDocument = {
      slug: input.slug,
      title: input.title,
      category: input.category,
      surface: input.surface,
      modelId: input.modelId,
      promptTemplate: input.promptTemplate,
      settings: settings.data,
      coverUrl: input.coverUrl,
      order: input.order,
      active: input.active,
      ...(input.description ? { description: input.description } : {}),
      ...(inputs.data.length > 0 ? { inputs: inputs.data } : {}),
      ...(input.inputMode ? { inputMode: input.inputMode } : {}),
      ...(input.subjectHint ? { subjectHint: input.subjectHint } : {}),
    }
    let preset: PresetDocument
    try {
      preset = validatePreset(candidate).preset
    } catch (caught) {
      throw new UserError(
        caught instanceof Error ? caught.message : "Invalid preset."
      )
    }
    const { presets } = await getCollections()
    const now = new Date()
    try {
      if (input.originalSlug === null) {
        await presets.insertOne({ ...preset, createdAt: now, updatedAt: now })
        audit("preset created", admin.id, preset.slug)
      } else {
        const unset: Record<string, ""> = {}
        for (const key of [
          "description",
          "inputs",
          "inputMode",
          "subjectHint",
        ] as const)
          if (preset[key] === undefined) unset[key] = ""
        const result = await presets.updateOne(
          { slug: input.originalSlug },
          {
            $set: { ...preset, updatedAt: now },
            ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
          }
        )
        if (result.matchedCount === 0)
          throw new UserError("That preset no longer exists.")
        audit("preset updated", admin.id, preset.slug)
      }
    } catch (caught) {
      if (isDuplicateKeyError(caught))
        throw new UserError(`A preset with the slug "${preset.slug}" exists.`)
      throw caught
    }
    return { slug: preset.slug }
  })
}

/** Deletes a preset. Generations made with it keep their `presetId`; Effects stop listing it. */
export async function deletePreset(data: unknown): Result<null> {
  return runAction("admin", async () => {
    const admin = await requireAdminWrite()
    const { slug } = parse(presetSlugInput, data)
    const { presets } = await getCollections()
    const result = await presets.deleteOne({ slug })
    if (result.deletedCount === 0)
      throw new UserError("That preset no longer exists.")
    audit("preset deleted", admin.id, slug)
    return null
  })
}

// moderation -------------------------------------------------------------------

/**
 * Closes the open reports on a generation: "unpublish" takes it off
 * Community first (adminUnpublish, which resolves them as "unpublished"),
 * "dismiss" keeps it public. Answers how many reports were closed.
 */
export async function moderateGeneration(
  data: unknown
): Result<{ resolved: number }> {
  return runAction("admin", async () => {
    // Support may moderate too (decision 13.37).
    const admin = await requireSupportWrite()
    const input = parse(moderationInput, data)
    const { reports } = await getCollections()
    const open = await reports.countDocuments({
      generationId: input.generationId,
      resolvedAt: { $exists: false },
    })
    if (input.action === "unpublish") {
      const found = await adminUnpublish(input.generationId, admin.id)
      // A generation that is gone has nothing to unpublish; close its reports.
      if (!found)
        await resolveReports(input.generationId, admin.id, "unpublished")
    } else {
      await resolveReports(input.generationId, admin.id, "dismissed")
    }
    audit(`report ${input.action}`, admin.id, input.generationId)
    return { resolved: open }
  })
}

// link pages -------------------------------------------------------------------

/**
 * Disables or re-enables a link page (decision 13.64). A disabled page
 * answers 404 at /l/[slug]; its owner can still edit it but cannot lift
 * the block. Support may do this too, like moderation (decision 13.37).
 */
export async function setLinkPageDisabled(
  data: unknown
): Result<{ disabled: boolean }> {
  return runAction("admin", async () => {
    const staff = await requireSupportWrite()
    const input = parse(linkPageDisableInput, data)
    const { linkPages } = await getCollections()
    const now = new Date()
    const result = await linkPages.updateOne(
      { _id: input.id },
      input.disabled
        ? {
            $set: { disabled: true, disabledAt: now, disabledBy: staff.id },
          }
        : { $unset: { disabled: "", disabledAt: "", disabledBy: "" } }
    )
    if (result.matchedCount === 0)
      throw new UserError("That link page no longer exists.")
    audit(
      input.disabled ? "link page disabled" : "link page enabled",
      staff.id,
      input.id
    )
    return { disabled: input.disabled }
  })
}
