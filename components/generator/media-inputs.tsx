/* eslint-disable @next/next/no-img-element */
"use client"

import { useState } from "react"
import type { DragEvent } from "react"
import {
  AudioLines,
  Film,
  Image as ImageIcon,
  Loader2,
  Play,
  Trash2,
  X,
} from "lucide-react"

import { AssetLibraryModal } from "@/components/studio/asset-library"
import type {
  GeneratorTab,
  MediaItem,
  MediaKind,
  MediaRole,
  ModelEntry,
} from "@/generation/catalog"
import { ROLE_KIND, ROLE_LABEL } from "@/generation/catalog/media-inputs"
import type { AssetLibraryItem, AssetSelection } from "@/lib/studio/uploads"
import { cn } from "@/lib/utils"

import {
  kindsCaption,
  limitsCaption,
  referenceKinds,
  slotRoles,
  type PresetInputHint,
} from "./logic"

/**
 * The panel's media inputs (brief §9 item 4): frame / source slots only when
 * the active mode takes them, then the "Add references" drop zone for the
 * remaining roles with per-kind limits, then compact removable chips. Every
 * attachment stays visible (also one the current mode can't use, flagged), so
 * nothing is sent that the user can't see. Pickers carry `data-gate` so a
 * signed-out click opens sign-in instead (the layout's capture handler).
 */

export type MediaLibrary = {
  items: AssetLibraryItem[]
  onUpload: (file: File) => Promise<AssetSelection>
}

const KIND_ICON: Record<MediaKind, typeof ImageIcon> = {
  image: ImageIcon,
  video: Film,
  audio: AudioLines,
}

/** Slot names per tab and mode (our copy). */
export function slotLabel(
  role: MediaRole,
  tab: GeneratorTab,
  inputMode: string | undefined
): string {
  if (tab === "motion") {
    if (role === "source") return "Motion to copy"
    if (role === "start") return "Your character"
  }
  if (role === "source")
    return inputMode === "extend" ? "Video to extend" : "Video to edit"
  if (role === "video") return "Video reference"
  if (role === "audio") return "Audio reference"
  return ROLE_LABEL[role]
}

function Preview({ item }: { item: MediaItem }) {
  const kind = item.kind ?? ROLE_KIND[item.role]
  if (kind === "video")
    return (
      <video
        src={item.url}
        muted
        playsInline
        preload="metadata"
        className="size-full object-cover"
      />
    )
  if (kind === "audio")
    return (
      <span className="flex size-full items-center justify-center bg-white/5">
        <AudioLines className="size-5 text-muted-foreground" aria-hidden />
      </span>
    )
  return (
    <img
      src={item.url}
      alt={item.name ?? "Reference image"}
      className="size-full object-cover"
    />
  )
}

function RemoveButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="absolute top-1.5 right-1.5 z-[2] flex size-6 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md transition-colors hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <X className="size-3.5" />
    </button>
  )
}

function SlotTile({
  role,
  label,
  required,
  item,
  media,
  library,
  onAdd,
  onRemove,
  tall,
  hint,
}: {
  role: MediaRole
  label: string
  required: boolean
  /** An effect's note for this input. */
  hint?: string
  item: MediaItem | undefined
  media: readonly MediaItem[]
  library: MediaLibrary
  onAdd: (role: MediaRole, selection: AssetSelection[]) => void
  onRemove: (id: string) => void
  tall?: boolean
}) {
  const kind = ROLE_KIND[role]
  const Icon = KIND_ICON[kind]
  const action = `${item ? "Replace" : "Add"} ${label.toLowerCase()}`
  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-xl border border-white/5 bg-white/[0.04]",
        tall ? "h-40" : "h-[134px]"
      )}
    >
      <AssetLibraryModal
        items={library.items}
        onUpload={library.onUpload}
        accept={[kind]}
        excludeIds={media.filter((m) => m.role !== role).map((m) => m.url)}
        onSelect={(selection) => onAdd(role, [selection])}
        trigger={
          <button
            type="button"
            aria-label={action}
            title={action}
            data-gate="upload"
            data-gate-label={action}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl text-center transition-colors outline-none hover:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            {item ? (
              <span className="absolute inset-0">
                <Preview item={item} />
              </span>
            ) : (
              <>
                <span className="flex size-9 items-center justify-center rounded-full bg-white/10">
                  <Icon className="size-4 text-foreground" aria-hidden />
                </span>
                <span className="px-2 text-sm leading-5 font-medium text-foreground">
                  {label}
                </span>
                {hint ? (
                  <span className="line-clamp-2 px-3 text-xs leading-4 text-muted-foreground">
                    {hint}
                  </span>
                ) : null}
              </>
            )}
          </button>
        }
      />
      {item ? (
        <>
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pt-6 pb-1.5 text-xs font-medium text-white">
            {label}
          </span>
          <RemoveButton
            label={`Remove ${label.toLowerCase()}`}
            onClick={() => onRemove(item.id)}
          />
        </>
      ) : (
        <span className="pointer-events-none absolute top-1.5 right-1.5 rounded-full bg-white/5 px-1.5 text-[11px] leading-4 text-muted-foreground">
          {required ? "Required" : "Optional"}
        </span>
      )}
    </div>
  )
}

export function MediaInputs({
  model,
  tab,
  inputMode,
  roles,
  isRequired,
  media,
  library,
  uploading,
  onAdd,
  onRemove,
  onDropFiles,
  hints,
}: {
  model: ModelEntry
  tab: GeneratorTab
  inputMode: string | undefined
  /** The active mode's role caps (inputRoles). */
  roles: Partial<Record<MediaRole, number>>
  isRequired: (role: MediaRole) => boolean
  media: readonly MediaItem[]
  library: MediaLibrary
  uploading: boolean
  onAdd: (role: MediaRole | "auto", selection: AssetSelection[]) => void
  onRemove: (id: string) => void
  onDropFiles: (files: File[]) => void
  /** An applied effect's inputs: slot names, Required badges and notes. */
  hints?: readonly PresetInputHint[]
}) {
  const hintFor = (role: MediaRole) => hints?.find((h) => h.role === role)
  const referenceHints = (hints ?? []).filter(
    (h) => !slotRoles(roles).includes(h.role) && (roles[h.role] ?? 0) > 0
  )
  const [dragging, setDragging] = useState(false)
  const slots = slotRoles(roles)
  const kinds = referenceKinds(roles)
  const references = media.filter((item) => !slots.includes(item.role))
  const accepted = new Set<MediaRole>(
    Object.entries(roles)
      .filter(([, max]) => (max ?? 0) > 0)
      .map(([role]) => role as MediaRole)
  )
  const remaining = Object.fromEntries(
    kinds.map(({ kind, role, max }) => [
      kind,
      Math.max(0, max - media.filter((item) => item.role === role).length),
    ])
  ) as Partial<Record<MediaKind, number>>
  const totalRemaining = Object.values(remaining).reduce(
    (sum, n) => sum + (n ?? 0),
    0
  )
  const frameSlots = slots.filter((role) => role === "start" || role === "end")
  const otherSlots = slots.filter((role) => role !== "start" && role !== "end")

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const files = Array.from(event.dataTransfer.files)
    if (files.length) onDropFiles(files)
  }

  if (!slots.length && !kinds.length && !references.length) return null

  return (
    <div className="flex flex-col gap-2" aria-label="Media inputs" role="group">
      {otherSlots.map((role) => (
        <SlotTile
          key={role}
          role={role}
          label={hintFor(role)?.label ?? slotLabel(role, tab, inputMode)}
          required={hintFor(role)?.required ?? isRequired(role)}
          hint={hintFor(role)?.hint}
          item={media.find((item) => item.role === role)}
          media={media}
          library={library}
          onAdd={onAdd}
          onRemove={onRemove}
          tall={tab === "motion"}
        />
      ))}
      {frameSlots.length ? (
        <div
          className={cn(
            "grid gap-2",
            frameSlots.length > 1 ? "grid-cols-2" : "grid-cols-1"
          )}
        >
          {frameSlots.map((role) => (
            <SlotTile
              key={role}
              role={role}
              label={hintFor(role)?.label ?? slotLabel(role, tab, inputMode)}
              required={hintFor(role)?.required ?? isRequired(role)}
              hint={hintFor(role)?.hint}
              item={media.find((item) => item.role === role)}
              media={media}
              library={library}
              onAdd={onAdd}
              onRemove={onRemove}
              tall={tab === "motion"}
            />
          ))}
        </div>
      ) : null}
      {kinds.length ? (
        <div
          className={cn(
            "relative rounded-xl bg-white/5 p-1",
            dragging && "ring-2 ring-ring"
          )}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="relative flex h-[148px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/10 px-4 text-center md:h-40">
            <span className="flex -space-x-2" aria-hidden>
              {kinds.map(({ kind }) => {
                const Icon = KIND_ICON[kind]
                return (
                  <span
                    key={kind}
                    className="flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/10 backdrop-blur-md"
                  >
                    <Icon className="size-4" />
                  </span>
                )
              })}
            </span>
            <span className="text-sm leading-4 font-semibold text-foreground">
              {uploading ? "Uploading…" : "Add references"}
            </span>
            <span className="text-xs leading-4 text-muted-foreground">
              {referenceHints.length
                ? referenceHints
                    .map((h) => `${h.label}${h.required ? "" : " (optional)"}`)
                    .join(", ")
                : `${kindsCaption(kinds.map((k) => k.kind))} · ${limitsCaption(kinds)}`}
            </span>
            {referenceHints.some((h) => h.hint) ? (
              <span className="line-clamp-2 text-xs leading-4 text-muted-foreground/80">
                {referenceHints.find((h) => h.hint)?.hint}
              </span>
            ) : null}
            {uploading ? (
              <Loader2
                aria-hidden
                className="absolute top-3 right-3 size-4 animate-spin text-muted-foreground"
              />
            ) : null}
            <AssetLibraryModal
              items={library.items}
              onUpload={library.onUpload}
              accept={kinds.map((k) => k.kind)}
              kindLimits={remaining}
              maxSelections={totalRemaining}
              excludeIds={media.map((item) => item.url)}
              onSelectMany={(selection) => onAdd("auto", selection)}
              trigger={
                <button
                  type="button"
                  aria-label="Add references"
                  title="Add references"
                  data-gate="upload"
                  data-gate-label="Add references"
                  disabled={totalRemaining === 0 || uploading}
                  className="absolute inset-0 rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed"
                />
              }
            />
          </div>
        </div>
      ) : null}
      {references.length ? (
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Attached references"
          role="list"
        >
          {references.map((item, index) => {
            const kind = item.kind ?? ROLE_KIND[item.role]
            const usable = accepted.has(item.role)
            const name = `${kind[0]!.toUpperCase()}${kind.slice(1)} ${index + 1}`
            return (
              <div
                key={item.id}
                role="listitem"
                title={
                  usable
                    ? `${name}: ${item.name ?? item.url}`
                    : `${name} can't be used by ${model.label} here. Remove it or switch mode.`
                }
                className={cn(
                  "group relative size-14 overflow-hidden rounded-xl bg-white/5",
                  !usable && "opacity-60 ring-2 ring-destructive"
                )}
              >
                <Preview item={item} />
                {kind === "video" ? (
                  <Play
                    aria-hidden
                    className="pointer-events-none absolute bottom-1 left-1 size-3 fill-white text-white drop-shadow"
                  />
                ) : null}
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  title={`Remove ${name}`}
                  onClick={() => onRemove(item.id)}
                  className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-full bg-black/70 text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <X className="size-3" />
                </button>
              </div>
            )
          })}
          {references.length > 1 ? (
            <button
              type="button"
              aria-label="Remove all references"
              title="Remove all references"
              onClick={() => references.forEach((item) => onRemove(item.id))}
              className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-white/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Trash2 className="size-4" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
