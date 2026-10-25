import { MODELS } from "@/generation/catalog"
import { fieldLabel, isHiddenField } from "@/generation/catalog/parse-settings"
import type { SettingField } from "@/generation/catalog/types"

/**
 * Readable rows for a generation's or an effect's settings (the Details
 * list of `/g/[id]` and `/effects/[slug]`). Labels and enum value names come
 * from the catalog; keys the model no longer has keep a plain label. Pure.
 */

export type DetailRow = { id: string; label: string; value: string }

function valueText(
  key: string,
  value: string | number | boolean,
  field?: SettingField
): string {
  if (typeof value === "boolean") return value ? "On" : "Off"
  if (field?.type === "enum") {
    const label = field.labels?.[String(value)]
    if (label) return label
  }
  if (field?.type === "range" && field.unit) return `${value} ${field.unit}`
  if (key === "duration") return `${value} s`
  return String(value)
}

export function settingRows(
  modelId: string,
  settings: Record<string, string | number | boolean>
): DetailRow[] {
  const model = MODELS.find((entry) => entry.id === modelId)
  const fields: Record<string, SettingField> = { ...model?.settings }
  for (const workflow of model?.workflows ?? [])
    for (const [key, field] of Object.entries(workflow.settings ?? {}))
      fields[key] ??= field
  const order = Object.keys(fields)
  return Object.entries(settings)
    .filter(([key, value]) => {
      if (value === "" || value === null || value === undefined) return false
      const field = fields[key]
      // Lookup ids (style or preset UUIDs) and hidden fields mean nothing to a reader.
      return !(field && (isHiddenField(field) || field.type === "lookup"))
    })
    .sort(
      ([a], [b]) =>
        (order.indexOf(a) + 1 || order.length + 1) -
        (order.indexOf(b) + 1 || order.length + 1)
    )
    .map(([key, value]) => ({
      id: key,
      label: fieldLabel(key, fields[key]),
      value: valueText(key, value, fields[key]),
    }))
}
