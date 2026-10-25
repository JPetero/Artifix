"use client"

import { useId } from "react"
import { Minus, Plus, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ShotsField } from "@/generation/catalog/types"
import {
  encodeShots,
  shotsDuration,
  shotsOf,
  type Shot,
} from "@/generation/catalog/structured"
import { NONE } from "@/generation/catalog/types"
import { cn } from "@/lib/utils"

/**
 * ShotEditor — the multi-shot list of a `shots` setting (Kling 3.0 / O3
 * `multi_prompt`): up to `maxShots` shots, each a prompt with a character
 * count and a whole-second duration stepper. The value is the setting's
 * canonical JSON string (generation/catalog/structured.ts); removing the last
 * shot clears it. Blank prompts are kept while the user types, so the catalog
 * names them ("Shot 2: describe the shot.") instead of dropping them.
 */
export interface ShotEditorProps {
  field: ShotsField
  value: unknown
  onChange: (value: string) => void
  className?: string
}

export function ShotEditor({
  field,
  value,
  onChange,
  className,
}: ShotEditorProps) {
  const id = useId()
  const shots = shotsOf(value)
  const commit = (next: Shot[]) =>
    onChange(next.length ? encodeShots(next) : NONE)
  const update = (index: number, patch: Partial<Shot>) =>
    commit(shots.map((shot, i) => (i === index ? { ...shot, ...patch } : shot)))
  const total = shotsDuration(shots)
  const label = field.label ?? "Shots"

  return (
    <div
      className={cn("flex flex-col gap-2", className)}
      role="group"
      aria-label={label}
    >
      {shots.map((shot, index) => {
        const promptId = `${id}-shot-${index}`
        const over = shot.prompt.length > field.promptMaxLength
        return (
          <div
            key={index}
            className="flex flex-col gap-1.5 rounded-xl border border-white/5 bg-white/[0.03] p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={promptId}
                className="text-xs font-medium text-muted-foreground"
              >
                Shot {index + 1}
              </label>
              <div className="flex items-center gap-1">
                <DurationStepper
                  value={shot.duration}
                  min={field.minDuration}
                  max={field.maxDuration}
                  label={`Shot ${index + 1} duration`}
                  onChange={(duration) => update(index, { duration })}
                />
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove shot ${index + 1}`}
                  title={`Remove shot ${index + 1}`}
                  onClick={() => commit(shots.filter((_, i) => i !== index))}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
            <textarea
              id={promptId}
              rows={2}
              value={shot.prompt}
              maxLength={field.promptMaxLength}
              aria-invalid={over || undefined}
              placeholder="What happens in this shot"
              onChange={(event) =>
                update(index, { prompt: event.target.value })
              }
              className="min-h-14 w-full resize-y rounded-lg bg-transparent px-1 text-sm leading-5 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="self-end text-[11px] text-muted-foreground tabular-nums">
              {shot.prompt.length} / {field.promptMaxLength}
            </span>
          </div>
        )
      })}
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={shots.length >= field.maxShots}
          onClick={() =>
            commit([
              ...shots,
              {
                prompt: "",
                duration: Math.min(
                  field.maxDuration,
                  Math.max(field.minDuration, 3)
                ),
              },
            ])
          }
        >
          <Plus /> Add shot
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {shots.length
            ? `${shots.length} of ${field.maxShots} · ${total} s total`
            : `Up to ${field.maxShots} shots`}
        </span>
      </div>
    </div>
  )
}

function DurationStepper({
  value,
  min,
  max,
  label,
  onChange,
}: {
  value: number
  min: number
  max: number
  label: string
  onChange: (value: number) => void
}) {
  return (
    <div
      className="flex h-7 items-center rounded-lg bg-white/5"
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        aria-label={`${label}: shorter`}
        title={`${label}: shorter`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-40"
      >
        <Minus className="size-3.5" />
      </button>
      <span className="min-w-8 text-center text-xs font-medium tabular-nums">
        {value} s
      </span>
      <button
        type="button"
        aria-label={`${label}: longer`}
        title={`${label}: longer`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-40"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  )
}
