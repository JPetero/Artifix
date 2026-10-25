"use client"

import { useEffect, useId, useMemo, useRef, type ReactNode } from "react"
import { ChevronRight, SlidersHorizontal } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import {
  SettingsDialog,
  type SettingLookups,
} from "@/components/studio/settings-dialog"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import type {
  EnumField,
  ModelEntry,
  RangeField,
  SettingField,
} from "@/generation/catalog"
import { NONE } from "@/generation/catalog"
import { settingsFor } from "@/generation/catalog/mappers"
import {
  fieldLabel,
  parseField,
  rangeIsInteger,
} from "@/generation/catalog/parse-settings"
import { matureSettingsFor, type MatureSetting } from "@/lib/mature/gate"
import { useMatureContent } from "@/lib/mature/use-mature"
import { cn } from "@/lib/utils"

/**
 * The panel's settings row (brief §9 item 6): up to three inline tiles
 * (duration, aspect ratio, resolution) and More, which opens SettingsDialog
 * with every setting of the active workflow. Tiles render only when the
 * workflow has the field; their options come from the catalog.
 *
 * Mature-gated settings (Marketing Studio Image's moderation, decision
 * 13.31) show only while the viewer has mature content on; an eligible
 * viewer gets the "Mature content" switch at the end of the dialog. A gated
 * value the viewer may not use is reset to its standard value.
 */

const TILE =
  "group/tile flex h-[54px] min-w-0 items-center justify-between gap-2 rounded-xl bg-white/5 px-3 text-left transition-colors outline-none hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-white/10"

function TileFace({ caption, value }: { caption: string; value: ReactNode }) {
  return (
    <>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs leading-[18px] font-medium text-muted-foreground">
          {caption}
        </span>{" "}
        <span className="truncate text-sm leading-5 font-medium text-foreground">
          {value}
        </span>
      </span>
      <ChevronRight
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-colors group-hover/tile:text-foreground"
      />
    </>
  )
}

const AUTO = "__auto__"

function EnumTile({
  name,
  field,
  value,
  onChange,
}: {
  name: string
  field: EnumField
  value: unknown
  onChange: (value: unknown) => void
}) {
  const label = fieldLabel(name, field)
  const current = parseField(name, field, value, "clamp").value
  const selected = current === undefined ? AUTO : String(current)
  const options = [
    ...(field.noDefault
      ? [{ value: AUTO, label: field.noneLabel ?? "Auto" }]
      : []),
    ...field.values.map((v) => ({ value: v, label: field.labels?.[v] ?? v })),
  ]
  const shown = options.find((o) => o.value === selected)?.label ?? selected
  return (
    <Select
      value={selected}
      onValueChange={(next) => {
        if (typeof next !== "string") return
        onChange(next === AUTO ? NONE : field.integer ? Number(next) : next)
      }}
    >
      <SelectTrigger
        bare
        aria-label={`${label}: ${shown}`}
        render={<button type="button" className={TILE} />}
      >
        <TileFace caption={label} value={shown} />
      </SelectTrigger>
      <SelectContent
        variant="picker"
        surface="solid"
        side="right"
        align="start"
        sideOffset={8}
        collisionPadding={16}
      >
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function RangeTile({
  name,
  field,
  value,
  onChange,
}: {
  name: string
  field: RangeField
  value: unknown
  onChange: (value: unknown) => void
}) {
  const label = fieldLabel(name, field)
  const current = parseField(name, field, value, "clamp").value
  const number = typeof current === "number" ? current : field.default
  const shown = current === undefined ? "Auto" : `${number}${field.unit ?? ""}`
  const step = field.step ?? (rangeIsInteger(field) ? 1 : 0.01)
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={TILE}
            aria-label={`${label}: ${shown}`}
          />
        }
      >
        <TileFace caption={label} value={shown} />
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={8}
        className="w-64 gap-3 bg-(--surface-bg) p-3"
      >
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{label}</span>
          <span className="font-semibold tabular-nums">{shown}</span>
        </div>
        <Slider
          aria-label={label}
          min={field.min}
          max={field.max}
          step={step}
          value={[number]}
          onValueChange={(next) =>
            onChange(Array.isArray(next) ? next[0] : next)
          }
        />
        <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
          <span>
            {field.min}
            {field.unit ?? ""}
          </span>
          <span>
            {field.max}
            {field.unit ?? ""}
          </span>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** The "Mature content" switch, for eligible viewers of a model with gated settings. */
function MatureContentSwitch({
  checked,
  pending,
  error,
  onCheckedChange,
}: {
  checked: boolean
  pending: boolean
  error: string | null
  onCheckedChange: (on: boolean) => void
}) {
  const id = useId()
  return (
    <div className="mt-3 flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm leading-5 font-medium">
          Mature content
        </label>
        <Switch
          id={id}
          checked={checked}
          disabled={pending}
          onCheckedChange={(next) => onCheckedChange(Boolean(next))}
        />
      </div>
      <p className="text-xs leading-4 text-muted-foreground">
        Shows Moderation on Marketing Studio Image. Relaxed only lowers the
        provider’s moderation to its “low” level: the provider still blocks
        disallowed content, and relaxed runs can’t be published to Community.
      </p>
      {error ? (
        <p role="alert" className="text-xs leading-4 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** Gated settings: hidden unless enabled, and reset when the viewer may not use them. */
function useMatureGate(
  modelId: string,
  values: Record<string, unknown>,
  onChange: (key: string, value: unknown) => void
) {
  const gate = useAuthGate()
  const gated: readonly MatureSetting[] = useMemo(
    () => matureSettingsFor(modelId),
    [modelId]
  )
  const viewerId = gate.viewer?.id ?? null
  const mature = useMatureContent(viewerId, gated.length > 0)
  const enabled = mature.state?.enabled === true
  // Known once the state loaded, or at once when signed out.
  const known = !viewerId || mature.state !== null
  const relaxed = gated
    .filter((setting) => String(values[setting.key]) === setting.relaxed)
    .map((setting) => setting.key)
    .join(",")
  const change = useRef(onChange)
  useEffect(() => {
    change.current = onChange
  })
  useEffect(() => {
    if (enabled || !known || !relaxed) return
    for (const setting of gated)
      if (relaxed.split(",").includes(setting.key))
        change.current(setting.key, setting.standard)
  }, [enabled, known, relaxed, gated])
  return {
    hidden: enabled ? [] : gated.map((setting) => setting.key),
    footer:
      gated.length > 0 && mature.state?.eligible ? (
        <MatureContentSwitch
          checked={mature.state.optIn}
          pending={mature.pending}
          error={mature.error}
          onCheckedChange={mature.setOptIn}
        />
      ) : null,
  }
}

export function SettingsRow({
  model,
  keys,
  values,
  onChange,
  workflow,
  inputMode,
  lookups,
  lookupMessages,
  exclude,
}: {
  model: ModelEntry
  /** The inline tiles, from `inlineSettingKeys`. */
  keys: readonly string[]
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => void
  workflow?: string
  inputMode?: string
  lookups?: SettingLookups
  lookupMessages?: Readonly<Record<string, string>>
  /** Keys the dialog leaves to the panel (the shot list). */
  exclude?: readonly string[]
}) {
  const mature = useMatureGate(model.id, values, onChange)
  const excluded = [...(exclude ?? []), ...mature.hidden]
  const fields = new Map<string, SettingField>(
    settingsFor(model, { workflow, inputMode })
  )
  const moreCount = [...fields.keys()].filter(
    (key) => !keys.includes(key) && !excluded.includes(key)
  ).length
  return (
    <div className="grid grid-cols-2 gap-2">
      {keys.map((key) => {
        const field = fields.get(key)
        if (field?.type === "enum")
          return (
            <EnumTile
              key={key}
              name={key}
              field={field}
              value={values[key]}
              onChange={(v) => onChange(key, v)}
            />
          )
        if (field?.type === "range")
          return (
            <RangeTile
              key={key}
              name={key}
              field={field}
              value={values[key]}
              onChange={(v) => onChange(key, v)}
            />
          )
        return null
      })}
      <SettingsDialog
        model={model}
        values={values}
        onChange={onChange}
        workflow={workflow}
        inputMode={inputMode}
        lookups={lookups}
        lookupMessages={lookupMessages}
        exclude={excluded}
        footer={mature.footer}
        trigger={
          <button
            type="button"
            className={cn(TILE, keys.length % 2 === 0 && "col-span-2")}
          >
            <span className="flex min-w-0 items-center gap-2">
              <SlidersHorizontal
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm leading-5 font-medium text-foreground">
                  Settings
                </span>{" "}
                <span className="truncate text-xs leading-[18px] text-muted-foreground">
                  {moreCount ? `${moreCount} more` : "All options"}
                </span>
              </span>
            </span>
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
          </button>
        }
      />
    </div>
  )
}
