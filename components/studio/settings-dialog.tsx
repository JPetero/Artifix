"use client"

import { useId, useState } from "react"
import type { ReactElement, ReactNode } from "react"
import { Dices } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { settingsFor } from "@/generation/catalog/mappers"
import {
  dependencyMet,
  fieldLabel,
  parseField,
  rangeIsInteger,
} from "@/generation/catalog/parse-settings"
import { NONE } from "@/generation/catalog/types"
import type {
  EnumField,
  ModelEntry,
  SettingField,
} from "@/generation/catalog/types"
import { cn } from "@/lib/utils"

import { ColorInput, PaletteInput } from "./color-inputs"
import { ShotEditor } from "./shot-editor"

/** Options for `lookup` settings (Soul styles, presets), keyed by the field's `source`. */
export type SettingLookups = Readonly<
  Record<string, readonly { value: string; label: string }[]>
>

/** Every setting the active model declares, rendered from the catalog. */
export interface SettingsDialogProps {
  trigger: ReactElement
  model: ModelEntry
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => void
  /** Active workflow id: only its settings are shown (model-catalog §4.1 rule 1). */
  workflow?: string
  /** Active input mode: settings of that mode's workflows, when no workflow is given. */
  inputMode?: string
  /**
   * Options for lookup settings. An optional lookup without options is not
   * rendered; a required one shows its `lookupMessages` line instead.
   */
  lookups?: SettingLookups
  /** Status per lookup source while its options are missing ("Sign in…"). */
  lookupMessages?: Readonly<Record<string, string>>
  /** Setting keys the page renders elsewhere (the generator's shot editor). */
  exclude?: readonly string[]
  /** Extra content under the settings (the generator's content settings). */
  footer?: ReactNode
}

export function SettingsDialog({
  trigger,
  model,
  values,
  onChange,
  workflow,
  inputMode,
  lookups,
  lookupMessages,
  exclude,
  footer,
}: SettingsDialogProps) {
  const [open, setOpen] = useState(false)
  const fields = settingsFor(model, { workflow, inputMode })
  // A dependent setting (the shot type while Multi-shot is on) shows only
  // while its dependency holds, read the way the request parses it.
  const parsed = Object.fromEntries(
    fields.map(([key, field]) => [
      key,
      parseField(key, field, values[key], "clamp").value,
    ])
  )
  const visible = fields.filter(
    ([key, field]) =>
      !exclude?.includes(key) &&
      dependencyMet(field, parsed) &&
      (field.type !== "lookup" ||
        field.required ||
        (lookups?.[field.source]?.length ?? 0) > 0)
  )
  // Advanced fields (seeds, negative prompts) go last, under their own heading.
  const entries = [
    ...visible.filter(([, field]) => !field.advanced),
    ...visible.filter(([, field]) => field.advanced),
  ]
  const firstAdvanced = entries.find(([, field]) => field.advanced)?.[0]
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{model.label} settings</DialogTitle>
          <DialogDescription>Applied to the next generation.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {entries.length === 0 ? (
            <p className="text-q-body-sm-regular text-q-text-secondary">
              This model has no settings.
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {entries.map(([key, field]) => (
                <div key={key} className="contents">
                  {key === firstAdvanced ? (
                    <p className="px-1 pt-3 text-q-caption-sm-medium text-q-text-secondary uppercase">
                      Advanced
                    </p>
                  ) : null}
                  <SettingRow
                    name={key}
                    field={field}
                    value={values[key]}
                    lookups={lookups}
                    lookupMessage={
                      field.type === "lookup"
                        ? lookupMessages?.[field.source]
                        : undefined
                    }
                    onChange={(v) => onChange(key, v)}
                  />
                  {field.description ? (
                    <p className="-mt-1 px-1 pb-1 text-q-caption-sm-regular text-q-text-secondary">
                      {field.description}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {footer}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** "aspectRatio" → "Aspect ratio". Kept for the template's callers. */
export function settingLabel(key: string, field?: SettingField): string {
  return fieldLabel(key, field)
}

const NONE_ITEM = "__none__"

function enumOptions(field: EnumField) {
  return [
    ...(field.noDefault
      ? [{ value: NONE_ITEM, label: field.noneLabel ?? "Auto" }]
      : []),
    ...field.values.map((v) => ({ value: v, label: field.labels?.[v] ?? v })),
  ]
}

function SettingRow({
  name,
  field,
  value,
  lookups,
  lookupMessage,
  onChange,
}: {
  name: string
  field: SettingField
  value: unknown
  lookups?: SettingLookups
  lookupMessage?: string
  onChange: (v: unknown) => void
}) {
  const id = useId()
  const label = fieldLabel(name, field)
  const current = parseField(name, field, value, "clamp").value

  if (field.type === "lookup" && !(lookups?.[field.source]?.length ?? 0))
    return (
      <div className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
        <span>{label}</span>
        <span
          className="text-right text-q-caption-sm-regular text-q-text-secondary"
          role="status"
        >
          {lookupMessage ?? "No options are available right now."}
        </span>
      </div>
    )

  if (field.type === "enum" || field.type === "lookup") {
    const options =
      field.type === "enum"
        ? enumOptions(field)
        : [
            { value: NONE_ITEM, label: field.required ? "Choose…" : "None" },
            ...(lookups?.[field.source] ?? []),
          ]
    const selected = current === undefined ? NONE_ITEM : String(current)
    return (
      <label className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
        <span>{label}</span>
        <Select
          value={selected}
          onValueChange={(v) => {
            if (typeof v !== "string") return
            if (v === NONE_ITEM) onChange(NONE)
            else
              onChange(field.type === "enum" && field.integer ? Number(v) : v)
          }}
        >
          <SelectTrigger size="sm" className="w-auto min-w-32">
            <SelectValue>
              {() =>
                options.find((option) => option.value === selected)?.label ??
                selected
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent variant="picker" surface="solid" align="end">
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
    )
  }

  if (field.type === "range") {
    const shown = typeof current === "number" ? current : field.default
    const unset = current === undefined
    return (
      <div className="flex flex-col gap-2 px-1 py-2 text-q-body-sm-medium">
        <div className="flex items-center justify-between">
          <span>{label}</span>
          <span className="flex items-center gap-2 text-q-caption-sm-regular text-q-text-secondary tabular-nums">
            {unset ? "Auto" : `${shown}${field.unit ?? ""}`}
            {field.noDefault && !unset ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onChange(undefined)}
              >
                Reset
              </Button>
            ) : null}
          </span>
        </div>
        <Slider
          aria-label={label}
          min={field.min}
          max={field.max}
          step={field.step ?? (rangeIsInteger(field) ? 1 : 0.01)}
          value={[shown]}
          onValueChange={(v) => onChange(Array.isArray(v) ? v[0] : v)}
        />
      </div>
    )
  }

  if (field.type === "text") {
    const text = typeof value === "string" ? value : (field.default ?? "")
    const over = field.maxLength !== undefined && text.length > field.maxLength
    return (
      <div className="flex flex-col gap-2 px-1 py-2 text-q-body-sm-medium">
        <label htmlFor={id}>{label}</label>
        <div
          className={cn(
            "q-field-control h-auto items-start py-2",
            over && "q-field-control-invalid"
          )}
        >
          <textarea
            id={id}
            className="q-field-input h-auto min-h-16 resize-y"
            value={text}
            placeholder={field.placeholder}
            maxLength={field.maxLength}
            aria-invalid={over || undefined}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
        {field.maxLength !== undefined ? (
          <span className="self-end text-q-caption-sm-regular text-q-text-secondary tabular-nums">
            {text.length.toLocaleString("en-US")} /{" "}
            {field.maxLength.toLocaleString("en-US")}
          </span>
        ) : null}
      </div>
    )
  }

  if (field.type === "shots")
    return (
      <div className="flex flex-col gap-2 px-1 py-2 text-q-body-sm-medium">
        <span>{label}</span>
        <ShotEditor field={field} value={value} onChange={onChange} />
      </div>
    )

  if (field.type === "palette" || field.type === "color")
    return (
      <div className="flex flex-col gap-2 px-1 py-2 text-q-body-sm-medium">
        <span>{label}</span>
        {field.type === "palette" ? (
          <PaletteInput
            field={field}
            label={label}
            value={value}
            onChange={onChange}
          />
        ) : (
          <ColorInput label={label} value={value} onChange={onChange} />
        )}
      </div>
    )

  if (field.type === "seed") {
    const raw =
      typeof value === "number" || typeof value === "string"
        ? String(value)
        : ""
    const randomize = () =>
      onChange(
        field.min +
          Math.floor(
            Math.random() * (Math.min(field.max, 2_147_483_647) - field.min + 1)
          )
      )
    return (
      <div className="flex flex-col gap-2 px-1 py-2 text-q-body-sm-medium">
        <label htmlFor={id}>{label}</label>
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={field.min}
            max={field.max}
            step={1}
            placeholder="Random"
            value={raw}
            onChange={(event) =>
              onChange(
                event.target.value === "" ? NONE : Number(event.target.value)
              )
            }
          />
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Randomize seed"
            title="Randomize seed"
            onClick={randomize}
          >
            <Dices />
          </Button>
        </div>
      </div>
    )
  }

  const on = typeof current === "boolean" ? current : field.default
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 px-1 text-q-body-sm-medium">
      <span id={id}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        onClick={() => onChange(!on)}
        className={cn(
          "relative h-6 w-10 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          on ? "bg-q-brand-primary" : "bg-q-transparent-light-15"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-5 rounded-full bg-background transition-transform",
            on ? "translate-x-4" : "translate-x-0"
          )}
        />
      </button>
    </div>
  )
}
