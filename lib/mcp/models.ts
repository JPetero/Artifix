import { resolveWorkflow } from "@/generation/catalog/mappers"
import {
  effectiveSettings,
  fieldLabel,
  isHiddenField,
  parseField,
  rangeIsInteger,
} from "@/generation/catalog/parse-settings"
import type {
  CatalogEntry,
  GenerationPlane,
  SettingField,
  Workflow,
} from "@/generation/catalog/types"

/**
 * The catalog as the MCP endpoint sees it (decision 13.73). Pure: no
 * database, no env. Version 1 is text-only, so a model is offered only
 * through its "text workflows": the ones that need no attached media, take
 * a prompt and need no lookup id (voices, styles, presets) that only the
 * website's pickers can list. Every setting described here is the
 * catalog's own field, from the workflows' `params` and `when` selects;
 * nothing is invented.
 */

/** A workflow that runs from a prompt alone. */
export function isTextWorkflow(
  entry: CatalogEntry,
  workflow: Workflow
): boolean {
  if (workflow.prompt === null) return false
  if ((workflow.requiredRoles ?? []).length > 0) return false
  if ((workflow.requireAnyOf ?? []).length > 0) return false
  return !Object.values(effectiveSettings(entry, workflow)).some(
    (field) => field.type === "lookup" && field.required && !field.dependsOn
  )
}

export function textWorkflows(entry: CatalogEntry): Workflow[] {
  return entry.workflows.filter((workflow) => isTextWorkflow(entry, workflow))
}

/** True when the model can run from a prompt alone. */
export function supportsTextOnly(entry: CatalogEntry): boolean {
  return textWorkflows(entry).length > 0
}

/** One setting as list_models describes it. */
export type McpSetting = {
  key: string
  label: string
  type:
    | "enum"
    | "number"
    | "integer"
    | "boolean"
    | "text"
    | "seed"
    | "shots"
    | "palette"
    | "color"
  description?: string
  required?: boolean
  default?: string | number | boolean
  /** enum: the accepted values (send one of them). */
  values?: string[]
  /** enum: display labels per value, when they differ. */
  labels?: Record<string, string>
  /** enum: values are whole numbers (send the number or its string). */
  integer?: boolean
  min?: number
  max?: number
  step?: number
  unit?: string
  maxLength?: number
  /** Only exists while another setting has this value. */
  dependsOn?: { key: string; value: string | number | boolean }
  /** What the value looks like, for the structured kinds. */
  format?: string
}

/**
 * Values of each `when` select that lead to a text workflow (e.g. a tier
 * whose other value needs a start frame), in the field's own order.
 */
function textSelectValues(entry: CatalogEntry): Map<string, string[]> {
  const out = new Map<string, Set<string>>()
  for (const workflow of textWorkflows(entry))
    for (const [key, value] of Object.entries(workflow.when ?? {}))
      out.set(key, (out.get(key) ?? new Set()).add(value))
  return new Map(
    [...out].map(([key, values]) => {
      const field = entry.settings[key]
      const order = field?.type === "enum" ? field.values : [...values]
      return [key, order.filter((value) => values.has(value))]
    })
  )
}

function describeField(
  key: string,
  field: SettingField,
  selectValues: string[] | undefined
): McpSetting | null {
  const base = {
    key,
    label: fieldLabel(key, field),
    ...(field.description ? { description: field.description } : {}),
    ...(field.required ? { required: true } : {}),
    ...(field.dependsOn
      ? {
          dependsOn: {
            key: field.dependsOn.key,
            value: field.dependsOn.value,
          },
        }
      : {}),
  }
  switch (field.type) {
    case "enum": {
      const values = selectValues ?? [...field.values]
      const labels = Object.fromEntries(
        values.flatMap((value) => {
          const label = field.labels?.[value]
          return label && label !== value ? [[value, label]] : []
        })
      )
      const fallback =
        field.noDefault || !values.includes(field.default)
          ? selectValues
            ? values[0]
            : undefined
          : field.default
      return {
        ...base,
        type: "enum",
        values,
        ...(Object.keys(labels).length ? { labels } : {}),
        ...(field.integer ? { integer: true } : {}),
        ...(fallback !== undefined && fallback !== ""
          ? { default: field.integer ? Number(fallback) : fallback }
          : {}),
      }
    }
    case "range":
      return {
        ...base,
        type: rangeIsInteger(field) ? "integer" : "number",
        min: field.min,
        max: field.max,
        ...(field.step !== undefined ? { step: field.step } : {}),
        ...(field.unit ? { unit: field.unit } : {}),
        ...(field.noDefault ? {} : { default: field.default }),
      }
    case "boolean":
      return { ...base, type: "boolean", default: field.default }
    case "text":
      return {
        ...base,
        type: "text",
        ...(field.maxLength !== undefined
          ? { maxLength: field.maxLength }
          : {}),
        ...(field.default ? { default: field.default } : {}),
      }
    case "seed":
      return {
        ...base,
        type: "seed",
        min: field.min,
        max: field.max,
        format: "A whole number; omit it for a random seed.",
      }
    case "shots":
      return {
        ...base,
        type: "shots",
        format: `A JSON array of ${field.minShots}–${field.maxShots} shots, each {"prompt": string (≤ ${field.promptMaxLength} characters), "duration": whole seconds ${field.minDuration}–${field.maxDuration}}.`,
      }
    case "palette":
      return {
        ...base,
        type: "palette",
        format: `Up to ${field.maxColors} colours as "#rrggbb", comma-separated.`,
      }
    case "color":
      return { ...base, type: "color", format: 'One colour as "#rrggbb".' }
    case "lookup":
      // Ids from lists only the website can show: not offered here.
      return null
  }
}

/**
 * The settings a model accepts for text-only runs, in the catalog's order:
 * every visible setting of its text workflows (first definition wins);
 * hidden and single-value settings are sent at their defaults and left out.
 */
export function textSettings(entry: CatalogEntry): McpSetting[] {
  const selects = textSelectValues(entry)
  const fields = new Map<string, SettingField>()
  for (const workflow of textWorkflows(entry))
    for (const [key, field] of Object.entries(
      effectiveSettings(entry, workflow)
    ))
      if (!fields.has(key) && !isHiddenField(field)) fields.set(key, field)
  // A select that picks between text workflows stays even when no text
  // workflow sends it (it is never sent, only routes).
  for (const key of selects.keys()) {
    const field = entry.settings[key]
    if (field && !fields.has(key) && !isHiddenField(field))
      fields.set(key, field)
  }
  const order = Object.keys(entry.settings)
  const rank = (key: string) => order.indexOf(key) + 1 || order.length + 1
  return [...fields]
    .sort(([a], [b]) => rank(a) - rank(b))
    .flatMap(([key, field]) => {
      const described = describeField(key, field, selects.get(key))
      // A select left with one text value routes silently: not a choice.
      if (described?.type === "enum" && described.values?.length === 1)
        return selects.has(key) ? [] : [described]
      return described ? [described] : []
    })
}

/** Setting keys a text-only run of this model may carry. */
export function textSettingKeys(entry: CatalogEntry): Set<string> {
  const keys = new Set<string>()
  for (const workflow of textWorkflows(entry)) {
    for (const key of Object.keys(effectiveSettings(entry, workflow)))
      keys.add(key)
    for (const key of Object.keys(workflow.when ?? {})) keys.add(key)
  }
  return keys
}

export type TextPlane =
  | { ok: true; plane: GenerationPlane; workflow: Workflow }
  | { ok: false; error: string }

/**
 * The plane a text-only request becomes, exactly as the website's dock
 * builds it: no media, the prompt, the settings as given. Unknown setting
 * keys are refused (the website drops them silently; an assistant is
 * better served by being told). A `when` select left out is set to the
 * first value that routes to a text workflow, so the run never lands on a
 * workflow that needs media. The catalog still validates everything again
 * in submitForUser (resolvePlane, strict).
 */
export function textPlane(
  entry: CatalogEntry,
  prompt: string,
  settings: Record<string, unknown>
): TextPlane {
  if (!supportsTextOnly(entry))
    return {
      ok: false,
      error: `${entry.label} needs an image, video or audio input, which this connection can't send yet. Use it on the website, or pick a model that works from a prompt (list_models).`,
    }
  const allowed = textSettingKeys(entry)
  const unknown = Object.keys(settings).filter((key) => !allowed.has(key))
  if (unknown.length)
    return {
      ok: false,
      error: `${entry.label} has no setting ${unknown.map((key) => `"${key}"`).join(", ")}. Call list_models to see the settings it accepts.`,
    }
  const filled: Record<string, unknown> = { ...settings }
  for (const [key, values] of textSelectValues(entry)) {
    if (filled[key] !== undefined || values.length === 0) continue
    const field = entry.settings[key]
    const current = field
      ? parseField(key, field, undefined, "clamp").value
      : undefined
    if (current === undefined || !values.includes(String(current)))
      filled[key] = values[0]
  }
  let workflow: Workflow
  try {
    workflow = resolveWorkflow(entry, { media: {}, settings: filled })
  } catch (caught) {
    return {
      ok: false,
      error: caught instanceof Error ? caught.message : "Invalid settings.",
    }
  }
  if (!isTextWorkflow(entry, workflow))
    return {
      ok: false,
      error: `These settings need an image, video or audio input for ${entry.label}, which this connection can't send yet. Change the settings (list_models shows the text-only values) or use the website.`,
    }
  return {
    ok: true,
    workflow,
    plane: {
      model: entry.id,
      ...(workflow.mode ? { inputMode: workflow.mode } : {}),
      prompt: { text: prompt },
      media: {},
      settings: filled,
    },
  }
}
