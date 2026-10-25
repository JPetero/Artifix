"use client"

import { useId, type ReactNode } from "react"
import { Layers, Sparkles, Wand2, X } from "lucide-react"

import { ShotEditor } from "@/components/studio/shot-editor"
import { Switch } from "@/components/ui/switch"
import type { ShotsField } from "@/generation/catalog"
import { cn } from "@/lib/utils"

/**
 * The prompt card (brief §9 item 5): label, the textarea with an example
 * placeholder, a character count against the workflow's documented limit
 * (with a hard stop), the "Enhance prompt" switch when the workflow has one
 * of its enhance settings, and Multi-shot with the shot editor where the
 * catalog sends shots. An applied effect shows as a removable chip: the
 * prompt is then the effect's subject.
 */

export type PromptToggle = {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

export function PromptCard({
  prompt,
  onPromptChange,
  placeholder,
  maxLength,
  takesPrompt,
  required,
  effect,
  enhance,
  multiShot,
  shots,
  onSubmitShortcut,
}: {
  prompt: string
  onPromptChange: (value: string) => void
  placeholder: string
  maxLength?: number
  takesPrompt: boolean
  required: boolean
  effect?: { title: string; onRemove: () => void } | null
  enhance?: PromptToggle | null
  multiShot?: PromptToggle | null
  shots?: {
    field: ShotsField
    value: unknown
    onChange: (value: string) => void
  } | null
  onSubmitShortcut: () => void
}) {
  const id = useId()
  const over = maxLength !== undefined && prompt.length > maxLength
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-white/5 p-3 transition-shadow duration-300 focus-within:bg-white/[0.07] has-[textarea:focus]:shadow-[0_0_0_1px_rgba(29,172,214,0.7),0_8px_28px_-10px_rgba(29,172,214,0.6)] motion-reduce:transition-none">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm leading-4 font-medium">
          {effect ? "Subject" : "Prompt"}
          {takesPrompt && !required ? (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              Optional
            </span>
          ) : null}
        </label>
        {takesPrompt ? (
          <span
            className={cn(
              "text-[11px] tabular-nums",
              over ? "text-destructive" : "text-muted-foreground"
            )}
            aria-live="polite"
          >
            {maxLength !== undefined
              ? `${prompt.length.toLocaleString("en-US")} / ${maxLength.toLocaleString("en-US")}`
              : prompt.length.toLocaleString("en-US")}
          </span>
        ) : null}
      </div>
      {effect ? (
        <span className="inline-flex max-w-full items-center gap-1.5 self-start rounded-lg bg-white/10 py-1 pr-1 pl-2 text-xs font-medium">
          <Sparkles aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">Effect: {effect.title}</span>
          <button
            type="button"
            aria-label={`Remove the ${effect.title} effect`}
            title={`Remove the ${effect.title} effect`}
            onClick={effect.onRemove}
            className="flex size-5 shrink-0 items-center justify-center rounded-md hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="size-3" />
          </button>
        </span>
      ) : null}
      {takesPrompt ? (
        <textarea
          id={id}
          value={prompt}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={over || undefined}
          rows={4}
          onChange={(event) => onPromptChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              onSubmitShortcut()
            }
          }}
          className="max-h-64 min-h-24 w-full resize-y [scrollbar-width:thin] bg-transparent text-sm leading-5 outline-none placeholder:text-muted-foreground"
        />
      ) : (
        <p id={id} className="text-sm leading-5 text-muted-foreground">
          {placeholder}
        </p>
      )}
      {enhance || multiShot ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {enhance ? (
            <ToggleChip
              toggle={enhance}
              icon={<Wand2 aria-hidden className="size-3.5" />}
            />
          ) : null}
          {multiShot ? (
            <ToggleChip
              toggle={multiShot}
              icon={<Layers aria-hidden className="size-3.5" />}
            />
          ) : null}
        </div>
      ) : null}
      {multiShot?.checked && shots ? (
        <ShotEditor
          field={shots.field}
          value={shots.value}
          onChange={shots.onChange}
          className="pt-1"
        />
      ) : null}
    </div>
  )
}

function ToggleChip({
  toggle,
  icon,
}: {
  toggle: PromptToggle
  icon: ReactNode
}) {
  const id = useId()
  return (
    <span className="inline-flex h-7 items-center gap-2 rounded-lg bg-white/5 pr-1.5 pl-2 text-xs font-medium">
      {icon}
      <label htmlFor={id} className="cursor-pointer">
        {toggle.label}
      </label>
      <Switch
        id={id}
        size="sm"
        checked={toggle.checked}
        onCheckedChange={(checked) => toggle.onChange(checked)}
      />
    </span>
  )
}
