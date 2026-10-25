"use client"

import { useMemo, useRef, useState } from "react"
import type { ReactElement } from "react"
import { Check, Search, Sparkle } from "lucide-react"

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
import type { Badge, ModelEntry } from "@/generation/catalog"
import { cn } from "@/lib/utils"

import { costLabel, filterModels, groupModels } from "./logic"
import { ModelMark, modelGradient } from "./model-art"
import { useModelPriceFrom } from "./pricing"

/**
 * The model picker modal (brief §9, model-catalog §4.1): a searchable grid of
 * the tab's models, grouped by maker, each with its mark, name, badges, the
 * one-line description and a "from ✦N" price once pricing provides one.
 */

const BADGE_CLASS: Record<Badge, string> = {
  // NEW carries the brand accent (decision 13.27's accent budget).
  NEW: "bg-primary text-primary-foreground",
  TOP: "bg-white text-black",
  FAST: "bg-white/10 text-foreground",
  "4K": "bg-white/10 text-foreground",
  AUDIO: "bg-white/10 text-foreground",
}

export function ModelBadges({
  badges,
  className,
}: {
  badges: readonly Badge[] | undefined
  className?: string
}) {
  if (!badges?.length) return null
  return (
    <span className={cn("flex flex-wrap items-center gap-1", className)}>
      {badges.map((badge) => (
        <span
          key={badge}
          className={cn(
            "inline-flex h-4 -skew-x-12 items-center rounded-[3px] px-1 font-heading text-[10px] leading-4 font-bold uppercase",
            BADGE_CLASS[badge]
          )}
        >
          {badge}
        </span>
      ))}
    </span>
  )
}

function PriceFrom({ modelId }: { modelId: string }) {
  const label = costLabel(useModelPriceFrom(modelId))
  if (label === null) return null
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground tabular-nums">
      from <Sparkle className="size-3 fill-current" aria-hidden /> {label}
    </span>
  )
}

function ModelOption({
  entry,
  selected,
  onSelect,
}: {
  entry: ModelEntry
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "group/option relative flex min-w-0 items-start gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        selected && "border-white/20 bg-white/[0.08]"
      )}
    >
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-xl shadow-[inset_0_2px_3px_rgba(255,255,255,0.06)]"
        style={{ backgroundImage: modelGradient(entry) }}
      >
        <ModelMark entry={entry} className="size-5 text-white" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pr-6">
          <span className="text-sm leading-5 font-semibold text-foreground">
            {entry.label}
          </span>
          <ModelBadges badges={entry.badges} />
        </span>
        <span className="line-clamp-2 text-xs leading-4 text-muted-foreground">
          {entry.description}
        </span>
        <PriceFrom modelId={entry.id} />
      </span>
      {selected ? (
        <span className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-3" aria-hidden />
        </span>
      ) : null}
    </button>
  )
}

export function ModelPicker({
  trigger,
  models,
  selected,
  onSelect,
  title,
}: {
  trigger: ReactElement
  models: readonly ModelEntry[]
  selected: string
  onSelect: (id: string) => void
  title: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)
  const groups = useMemo(
    () => groupModels(filterModels(models, query)),
    [models, query]
  )
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setQuery("")
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent
        size="xl"
        initialFocus={searchRef}
        className="h-[min(720px,calc(100dvh-4rem))]"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">
            Search the models and pick one for your next generation.
          </DialogDescription>
        </DialogHeader>
        <div className="px-2">
          <Input
            ref={searchRef}
            aria-label="Search models"
            placeholder="Search models"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            start={<Search />}
          />
        </div>
        <DialogBody className="min-h-0 flex-1">
          <div className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain p-1">
            {groups.length === 0 ? (
              <p
                className="py-10 text-center text-sm text-muted-foreground"
                role="status"
              >
                No models match “{query.trim()}”.
              </p>
            ) : (
              groups.map((group) => (
                <section
                  key={group.label}
                  aria-label={group.label}
                  className="flex flex-col gap-2"
                >
                  <h3 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {group.label}
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {group.models.map((entry) => (
                      <ModelOption
                        key={entry.id}
                        entry={entry}
                        selected={entry.id === selected}
                        onSelect={() => {
                          onSelect(entry.id)
                          setOpen(false)
                        }}
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
