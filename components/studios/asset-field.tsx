/* eslint-disable @next/next/no-img-element */
"use client"

import { useEffect, useMemo } from "react"
import { Film, ImagePlus, X } from "lucide-react"

import { useAuthGate } from "@/components/auth/auth-gate"
import { AssetLibraryModal } from "@/components/studio/asset-library"
import { Button } from "@/components/ui/button"
import type { StudioAsset } from "@/lib/studios/plane"
import {
  uploadAsset,
  useUploads,
  type AssetLibraryItem,
  type AssetSelection,
} from "@/lib/studio/uploads"

function toAsset(selection: AssetSelection): StudioAsset {
  return {
    id: selection.id,
    url: selection.src,
    kind: selection.kind,
    ...(selection.name ? { name: selection.name } : {}),
  }
}

/**
 * A studio's media input (decision 13.32): thumbnails of what is attached,
 * each removable, and an Add button that opens the app's asset picker
 * (uploads, plus this studio's results as `extra`). Signed out, Add opens the
 * sign-in modal instead. Only `kind` media can be picked, at most `max`.
 */
export function AssetField({
  label,
  hint,
  kind,
  max,
  value,
  onChange,
  extra = [],
  required = false,
}: {
  label: string
  hint?: string
  kind: "image" | "video"
  max: number
  value: readonly StudioAsset[]
  onChange: (next: StudioAsset[]) => void
  /** Generations of this page, offered beside the uploads. */
  extra?: readonly AssetLibraryItem[]
  required?: boolean
}) {
  const gate = useAuthGate()
  const uploads = useUploads((state) => state.items)
  const loaded = useUploads((state) => state.loaded)
  useEffect(() => {
    if (gate.signedIn && !loaded) void useUploads.getState().load()
  }, [gate.signedIn, loaded])
  const items = useMemo(() => {
    const seen = new Set<string>()
    return [...extra, ...uploads].filter((item) => {
      if (item.kind !== kind || seen.has(item.src)) return false
      seen.add(item.src)
      return true
    })
  }, [extra, kind, uploads])

  const room = max - value.length
  const noun = kind === "video" ? "video" : max > 1 ? "images" : "image"
  const Icon = kind === "video" ? Film : ImagePlus
  const trigger = (
    <Button variant="outline" size="sm" disabled={room <= 0}>
      <Icon aria-hidden />
      {value.length ? "Add more" : `Add ${noun}`}
    </Button>
  )

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">
          {label}
          {required ? null : (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              Optional
            </span>
          )}
        </span>
        {max > 1 ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {value.length}/{max}
          </span>
        ) : null}
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {value.map((asset) => (
          <div
            key={asset.id}
            className="relative size-16 overflow-hidden rounded-lg border border-white/10 bg-white/5"
          >
            {asset.kind === "video" ? (
              <video
                src={asset.url}
                muted
                playsInline
                preload="metadata"
                className="size-full object-cover"
              />
            ) : (
              <img
                src={asset.url}
                alt={asset.name ?? ""}
                className="size-full object-cover"
              />
            )}
            <button
              type="button"
              aria-label={`Remove ${asset.name ?? noun}`}
              onClick={() =>
                onChange(value.filter((item) => item.id !== asset.id))
              }
              className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X aria-hidden className="size-3" />
            </button>
          </div>
        ))}
        {room > 0 ? (
          gate.signedIn ? (
            <AssetLibraryModal
              trigger={trigger}
              items={items}
              onUpload={uploadAsset}
              accept={[kind]}
              maxSelections={room}
              kindLimits={{ [kind]: room }}
              excludeIds={value.map((asset) => asset.url)}
              onSelectMany={(selection) =>
                onChange([...value, ...selection.map(toAsset)].slice(0, max))
              }
            />
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => gate.openSignIn("Sign in to upload references.")}
            >
              <Icon aria-hidden />
              {`Add ${noun}`}
            </Button>
          )
        ) : null}
      </div>
    </div>
  )
}

/** A single-asset field over `AssetField`. */
export function SingleAssetField({
  value,
  onChange,
  ...props
}: Omit<Parameters<typeof AssetField>[0], "max" | "value" | "onChange"> & {
  value: StudioAsset | null
  onChange: (next: StudioAsset | null) => void
}) {
  return (
    <AssetField
      {...props}
      max={1}
      value={value ? [value] : []}
      onChange={(next) => onChange(next[0] ?? null)}
    />
  )
}
