import {
  getModel,
  type EnumField,
  type RangeField,
  type SettingField,
  type ShotsField,
} from "@/generation/catalog"
import { fieldLabel } from "@/generation/catalog/parse-settings"

/**
 * Catalog reads for the studio forms: every choice a studio offers is a
 * documented value of the model it runs on, with the catalog's label, so a
 * studio never invents an option (decision 13.32).
 */

export type Option = { value: string; label: string }

function field(modelId: string, key: string): SettingField {
  const found = getModel(modelId).settings[key]
  if (!found) throw new Error(`${modelId} has no "${key}" setting.`)
  return found
}

export function enumField(modelId: string, key: string): EnumField {
  const found = field(modelId, key)
  if (found.type !== "enum") throw new Error(`${modelId}.${key} is not a list.`)
  return found
}

export function rangeField(modelId: string, key: string): RangeField {
  const found = field(modelId, key)
  if (found.type !== "range")
    throw new Error(`${modelId}.${key} is not a range.`)
  return found
}

export function shotsField(modelId: string, key: string): ShotsField {
  const found = field(modelId, key)
  if (found.type !== "shots")
    throw new Error(`${modelId}.${key} is not a shot list.`)
  return found
}

/** The documented values of a list setting, with display labels. */
export function enumOptions(modelId: string, key: string): Option[] {
  const list = enumField(modelId, key)
  return list.values.map((value) => ({
    value,
    label: list.labels?.[value] ?? value,
  }))
}

/** A list setting's default value ("" for one without a default). */
export function enumDefault(modelId: string, key: string): string {
  return enumField(modelId, key).default
}

/** The setting's label as the generator shows it. */
export function settingLabel(modelId: string, key: string): string {
  return fieldLabel(key, field(modelId, key))
}

/** `value` when the list has it, else the list's default. */
export function enumOr(modelId: string, key: string, value: string): string {
  const list = enumField(modelId, key)
  return list.values.includes(value) ? value : list.default
}

/** The catalog label of a model (what the picker calls it). */
export function modelLabel(modelId: string): string {
  return getModel(modelId).label
}
