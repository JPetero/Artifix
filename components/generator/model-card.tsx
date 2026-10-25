"use client"

import { Pencil } from "lucide-react"

import { SiteMediaFill } from "@/components/site/site-media"
import type { ModelEntry } from "@/generation/catalog"
import { siteMediaKey } from "@/lib/site/media-keys"

import { ModelArt } from "./model-art"
import { ModelBadges, ModelPicker } from "./model-picker"

/**
 * The model card (brief §9 item 2): a preview area (the family's showcase
 * media, else our art; decision 13.34), the category label, the model name and Change, which
 * opens the model picker for the active tab.
 */
export function ModelCard({
  model,
  models,
  pickerTitle,
  onSelect,
}: {
  model: ModelEntry
  models: readonly ModelEntry[]
  pickerTitle: string
  onSelect: (id: string) => void
}) {
  return (
    <figure className="relative h-[130px] shrink-0 overflow-hidden rounded-xl border border-white/5">
      <SiteMediaFill mediaKey={siteMediaKey.model(model.family)}>
        <ModelArt entry={model} />
      </SiteMediaFill>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent"
      />
      <figcaption className="absolute inset-x-3 bottom-3 flex flex-col gap-0.5">
        <span className="font-heading text-[20px] leading-6 font-bold tracking-[-0.02em] text-white uppercase">
          {model.category}
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs leading-[18px] font-medium text-white/80">
            {model.label}
          </span>
          <ModelBadges badges={model.badges} />
        </span>
      </figcaption>
      <ModelPicker
        title={pickerTitle}
        models={models}
        selected={model.id}
        onSelect={onSelect}
        trigger={
          <button
            type="button"
            aria-label={`Change model (${model.label})`}
            title={`Change model (${model.label})`}
            className="absolute top-2 right-2 inline-flex h-6 items-center gap-1 rounded-lg border border-white/10 bg-black/30 px-2 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-black/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[popup-open]:bg-white data-[popup-open]:text-black"
          >
            <Pencil aria-hidden className="size-3" />
            Change
          </button>
        }
      />
    </figure>
  )
}
