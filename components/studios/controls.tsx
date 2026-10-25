/* eslint-disable @next/next/no-img-element */
"use client"

import { useId, type ReactNode } from "react"
import { Minus, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import type { LookupOption } from "@/generation/lookup-items"
import type { Option } from "@/lib/studios/fields"
import { useLookups } from "@/lib/studio/use-lookups"
import { cn } from "@/lib/utils"

/**
 * Form controls of the studio pages (decision 13.32): numbered step cards,
 * chip and select choices over catalog options, text fields with counters,
 * switches, a stepper and platform lookups (styles, presets). Every control
 * edits the form it is given; nothing here submits.
 */

const AUTO = "__auto__"

export function Step({
  index,
  title,
  description,
  children,
  aside,
}: {
  index: number
  title: string
  description?: string
  children: ReactNode
  /** Right side of the heading (a mode switch, a counter). */
  aside?: ReactNode
}) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-(--panel-bg) p-4 md:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/15 text-xs font-semibold tabular-nums"
          >
            {index}
          </span>
          <div className="flex flex-col gap-0.5">
            <h2 id={id} className="text-base leading-7 font-semibold">
              {title}
            </h2>
            {description ? (
              <p className="text-sm text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

function FieldLabel({
  htmlFor,
  label,
  optional,
  end,
}: {
  htmlFor?: string
  label: string
  optional?: boolean
  end?: ReactNode
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {optional ? (
          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
            Optional
          </span>
        ) : null}
      </label>
      {end}
    </div>
  )
}

const CHIP =
  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
const CHIP_ON = "border-white bg-white text-[rgb(11,11,11)]"
const CHIP_OFF =
  "border-white/12 bg-white/[0.03] text-foreground hover:bg-white/10"

/** One choice as a row of chips; `auto` adds an "Auto" chip for "". */
export function ChoiceChips({
  label,
  options,
  value,
  onChange,
  auto = false,
}: {
  label: string
  options: readonly Option[]
  value: string
  onChange: (value: string) => void
  auto?: boolean
}) {
  const all = auto ? [{ value: "", label: "Auto" }, ...options] : options
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex flex-wrap gap-2"
      >
        {all.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value || AUTO}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(option.value)}
              className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Cards for a few labelled choices with a line of description each. */
export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string; description: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]"
    >
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              on
                ? "border-white/70 bg-white/10"
                : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
            )}
          >
            <span className="text-sm font-semibold">{option.label}</span>
            <span className="text-xs leading-4 text-muted-foreground">
              {option.description}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** One choice as a select (long lists); `auto` adds "Auto" for "". */
export function ChoiceSelect({
  label,
  options,
  value,
  onChange,
  auto = false,
}: {
  label: string
  options: readonly Option[]
  value: string
  onChange: (value: string) => void
  auto?: boolean
}) {
  const all = auto ? [{ value: AUTO, label: "Auto" }, ...options] : options
  const selected = auto && !value ? AUTO : value
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <Select
        value={selected}
        onValueChange={(next) => {
          if (typeof next !== "string") return
          onChange(next === AUTO ? "" : next)
        }}
      >
        <SelectTrigger aria-label={label} className="w-full min-w-0">
          <SelectValue>
            {() =>
              all.find((option) => option.value === selected)?.label ?? selected
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent variant="picker" surface="solid">
          {all.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** A multi-line text field with a character counter when capped. */
export function TextBlock({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  rows = 3,
  optional = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  maxLength?: number
  rows?: number
  optional?: boolean
}) {
  const id = useId()
  const over = maxLength !== undefined && value.length > maxLength
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel
        htmlFor={id}
        label={label}
        optional={optional}
        end={
          maxLength !== undefined ? (
            <span
              className={cn(
                "text-xs tabular-nums",
                over ? "text-destructive" : "text-muted-foreground"
              )}
            >
              {value.length.toLocaleString("en-US")}/
              {maxLength.toLocaleString("en-US")}
            </span>
          ) : null
        }
      />
      <textarea
        id={id}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={over || undefined}
        className="w-full resize-y rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm leading-5 placeholder:text-muted-foreground focus-visible:border-white/30 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive"
      />
    </div>
  )
}

/** A one-line text field. */
export function TextLine({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  optional = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  maxLength?: number
  optional?: boolean
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel htmlFor={id} label={label} optional={optional} />
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

export function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {description ? (
          <span className="text-xs text-muted-foreground">{description}</span>
        ) : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

/** A whole-number stepper. */
export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  unit,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  unit?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`Less: ${label}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
        >
          <Minus aria-hidden />
        </Button>
        <span
          aria-live="polite"
          className="min-w-12 text-center text-sm font-semibold tabular-nums"
        >
          {value}
          {unit ? ` ${unit}` : ""}
        </span>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`More: ${label}`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
        >
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  )
}

/**
 * A platform list (Soul styles, Genjutsu style presets, Marketing Studio
 * presets) as picture chips, loaded through our lookups route once signed
 * in. `noneLabel` adds a chip that clears the choice.
 */
export function LookupChoice({
  label,
  source,
  value,
  onChange,
  signedIn,
  noneLabel,
}: {
  label: string
  source: string
  value: string | null
  onChange: (value: string | null) => void
  signedIn: boolean
  noneLabel?: string
}) {
  const { lookups, messages } = useLookups([source], signedIn)
  // The route's options carry their preview pictures.
  const options: readonly LookupOption[] = lookups[source] ?? []
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {options.length ? (
        <div
          role="radiogroup"
          aria-label={label}
          className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4 lg:grid-cols-5"
        >
          {noneLabel ? (
            <button
              type="button"
              role="radio"
              aria-checked={value === null}
              onClick={() => onChange(null)}
              className={cn(
                "flex aspect-[3/4] items-center justify-center rounded-lg border p-2 text-center text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                value === null
                  ? "border-white bg-white/10"
                  : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
              )}
            >
              {noneLabel}
            </button>
          ) : null}
          {options.map((option) => {
            const on = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange(option.value)}
                className={cn(
                  "relative flex aspect-[3/4] flex-col justify-end overflow-hidden rounded-lg border text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  on ? "border-white" : "border-white/10 hover:border-white/30"
                )}
              >
                {option.preview ? (
                  <img
                    src={option.preview}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 size-full object-cover"
                  />
                ) : null}
                <span className="relative bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-1.5 text-xs leading-4 font-medium text-white">
                  {option.label}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-white/12 px-3 py-2.5 text-xs text-muted-foreground">
          {messages[source] ?? "Loading options…"}
        </p>
      )}
    </div>
  )
}

/** A list of one-line scenes with add, remove and one-click ideas. */
export function SceneList({
  label,
  scenes,
  onChange,
  max,
  placeholder,
  ideas = [],
}: {
  label: string
  scenes: readonly string[]
  onChange: (scenes: string[]) => void
  max: number
  placeholder: string
  /** Each fills the first empty line (or adds one). */
  ideas?: readonly string[]
}) {
  const id = useId()
  const set = (index: number, text: string) =>
    onChange(scenes.map((scene, i) => (i === index ? text : scene)))
  const addIdea = (idea: string) => {
    const empty = scenes.findIndex((scene) => !scene.trim())
    if (empty >= 0) set(empty, idea)
    else if (scenes.length < max) onChange([...scenes, idea])
  }
  const unused = ideas.filter((idea) => !scenes.includes(idea))
  const full = scenes.length >= max && scenes.every((scene) => scene.trim())
  return (
    <div className="flex flex-col gap-2" role="group" aria-labelledby={id}>
      <div className="flex items-baseline justify-between gap-3">
        <span id={id} className="text-sm font-medium">
          {label}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {scenes.filter((scene) => scene.trim()).length}/{max}
        </span>
      </div>
      <ol className="flex flex-col gap-2">
        {scenes.map((scene, index) => (
          <li key={index} className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
              {index + 1}
            </span>
            <Input
              aria-label={`${label} ${index + 1}`}
              value={scene}
              placeholder={placeholder}
              onChange={(event) => set(index, event.target.value)}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}
              disabled={scenes.length <= 1}
              onClick={() => onChange(scenes.filter((_, i) => i !== index))}
            >
              <Minus aria-hidden />
            </Button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={scenes.length >= max}
          onClick={() => onChange([...scenes, ""])}
        >
          <Plus aria-hidden />
          Add a line
        </Button>
        {!full
          ? unused.slice(0, 4).map((idea) => (
              <button
                key={idea}
                type="button"
                onClick={() => addIdea(idea)}
                className={cn(
                  CHIP,
                  CHIP_OFF,
                  "h-7 max-w-full truncate text-xs"
                )}
              >
                + {idea}
              </button>
            ))
          : null}
      </div>
    </div>
  )
}
