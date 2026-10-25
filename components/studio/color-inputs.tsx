"use client"

import { Plus, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  encodePalette,
  normalizeHex,
  paletteColors,
} from "@/generation/catalog/structured"
import type { PaletteField } from "@/generation/catalog/types"
import { NONE } from "@/generation/catalog/types"

/**
 * Colour inputs for the `palette` and `color` setting kinds (Recraft
 * `colors` / `background_color`). Each swatch is a native colour picker
 * (keyboard and screen-reader friendly); values are hex strings that the
 * catalog sends as `{ rgb: [R, G, B] }` objects.
 */

const DEFAULT_COLOR = "#2f80ed"

function Swatch({
  color,
  label,
  onChange,
  onRemove,
}: {
  color: string
  label: string
  onChange: (hex: string) => void
  onRemove: () => void
}) {
  return (
    <span className="group relative inline-flex">
      <label
        className="relative flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/15 shadow-inner focus-within:ring-2 focus-within:ring-ring"
        style={{ backgroundColor: color }}
        title={`${label}: ${color}`}
      >
        <input
          type="color"
          aria-label={`${label}: ${color}`}
          value={color}
          onChange={(event) => {
            const hex = normalizeHex(event.target.value)
            if (hex) onChange(hex)
          }}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </label>
      <button
        type="button"
        aria-label={`Remove ${label.toLowerCase()}`}
        title={`Remove ${label.toLowerCase()}`}
        onClick={onRemove}
        className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-background text-foreground shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <X className="size-3" />
      </button>
    </span>
  )
}

export function PaletteInput({
  field,
  label,
  value,
  onChange,
}: {
  field: PaletteField
  label: string
  value: unknown
  onChange: (value: string) => void
}) {
  const colors = paletteColors(value).flatMap((c) => normalizeHex(c) ?? [])
  const commit = (next: string[]) =>
    onChange(next.length ? encodePalette(next) : NONE)
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={label}
    >
      {colors.map((color, index) => (
        <Swatch
          key={`${index}-${color}`}
          color={color}
          label={`Colour ${index + 1}`}
          onChange={(hex) =>
            commit(colors.map((c, i) => (i === index ? hex : c)))
          }
          onRemove={() => commit(colors.filter((_, i) => i !== index))}
        />
      ))}
      {colors.length < field.maxColors ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => commit([...colors, DEFAULT_COLOR])}
        >
          <Plus /> Add colour
        </Button>
      ) : null}
      {colors.length === 0 ? (
        <span className="text-xs text-muted-foreground">
          None: the model picks the colours.
        </span>
      ) : null}
    </div>
  )
}

export function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: unknown
  onChange: (value: string) => void
}) {
  const color = normalizeHex(value)
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      {color ? (
        <Swatch
          color={color}
          label={label}
          onChange={onChange}
          onRemove={() => onChange(NONE)}
        />
      ) : (
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onChange(DEFAULT_COLOR)}
          >
            <Plus /> Set colour
          </Button>
          <span className="text-xs text-muted-foreground">Auto</span>
        </>
      )}
    </div>
  )
}
