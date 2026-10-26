import { z } from "zod"

import {
  CREDIT_BUCKETS,
  GENERATION_STATUSES,
  MATURE_GRANTS,
  pricingRuleSchema,
  surfaceSchema,
  uuidV4,
} from "@/lib/db/schemas"

/**
 * Inputs of the /admin server actions (brief §9 "/admin"). Pure zod, so the
 * forms and the tests share the limits. Every action parses its input with
 * one of these after the admin check; nothing from the browser is trusted.
 */

export const objectIdHex = z.string().regex(/^[0-9a-f]{24}$/, "must be an id")

const modelId = z.string().trim().min(1).max(120)
const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be a kebab-case slug")
  .max(80)

/** The most one adjustment may move a bucket, either way. */
export const MAX_ADJUSTMENT = 1_000_000

export const adjustCreditsInput = z.object({
  userId: objectIdHex,
  bucket: z.enum(CREDIT_BUCKETS),
  delta: z
    .int()
    .min(-MAX_ADJUSTMENT)
    .max(MAX_ADJUSTMENT)
    .refine((value) => value !== 0, "must not be 0"),
  note: z.string().trim().min(1).max(500),
  /** Generated when the form renders: a resubmit of the same form is a no-op. */
  refId: uuidV4,
})

/** Mature content override for one user (decision 13.31). */
export const matureGrantInput = z.object({
  userId: objectIdHex,
  grant: z.enum(MATURE_GRANTS),
})

export const modelToggleInput = z.object({
  modelId,
  enabled: z.boolean(),
})

export const modelOverrideInput = z.object({
  modelId,
  /** null: the model's default rule; otherwise one catalog workflow id. */
  workflowId: z.string().trim().min(1).max(120).nullable(),
  /** The same schema `model_pricing` stores (lib/db/schemas.ts). */
  rule: pricingRuleSchema,
})

export const modelIdInput = z.object({ modelId })

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || undefined)

/**
 * The preset form. Settings and inputs travel as JSON text and are parsed
 * on the server; the assembled document then goes through validatePreset().
 */
export const presetFormInput = z.object({
  /** The slug being edited; null creates a new preset. */
  originalSlug: slug.nullable(),
  slug,
  title: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(60),
  surface: surfaceSchema,
  modelId,
  promptTemplate: z.string().max(4000),
  subjectHint: optionalText(60),
  description: optionalText(400),
  inputMode: optionalText(60),
  settingsJson: z.string().max(10_000),
  inputsJson: z.string().max(10_000),
  coverUrl: z.string().trim().min(1).max(2000),
  order: z.int().min(-100_000).max(100_000),
  active: z.boolean(),
})

export type PresetFormInput = z.input<typeof presetFormInput>

export const presetSlugInput = z.object({ slug })

export const moderationInput = z.object({
  generationId: uuidV4,
  action: z.enum(["unpublish", "dismiss"]),
})

/** /admin/link-pages (decision 13.64): take a page down, or put it back. */
export const linkPageDisableInput = z.object({
  id: uuidV4,
  disabled: z.boolean(),
})

/** /admin/generations filters (search params, so every field is optional). */
export const generationFilterInput = z.object({
  status: z.enum(GENERATION_STATUSES).optional().catch(undefined),
  model: z.string().trim().max(120).optional().catch(undefined),
  user: z.string().trim().max(320).optional().catch(undefined),
  cursor: z
    .string()
    .regex(/^\d{1,15}\.[0-9a-f-]{36}$/)
    .optional()
    .catch(undefined),
})

export type GenerationFilter = z.output<typeof generationFilterInput>
