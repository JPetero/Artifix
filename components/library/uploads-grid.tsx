/* eslint-disable @next/next/no-img-element -- uploads are served from our storage; no image proxy. */
"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { AudioLines, Loader2, Trash2 } from "lucide-react"

import { COVER_IMAGES } from "@/components/effects/cover-images"
import { ScreenEmptyState } from "@/components/studio/screen-empty-state"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { deleteUpload, listLibraryUploads } from "@/lib/library/actions"
import type { LibraryUpload } from "@/lib/library/types"

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * The Uploads tab: references the user uploaded (the `uploads` collection),
 * newest first, each removable. A removed upload leaves the reference
 * pickers; finished generations that used it keep their results.
 */
export function UploadsGrid() {
  const [items, setItems] = useState<LibraryUpload[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<LibraryUpload | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    listLibraryUploads()
      .then((result) => {
        if (!alive) return
        if (result.ok) setItems(result.data)
        else setError(result.error)
      })
      .catch(() => {
        if (alive) setError("Your uploads could not load. Try again.")
      })
    return () => {
      alive = false
    }
  }, [])

  const confirmDelete = async () => {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const result = await deleteUpload({ id: pending.id })
      if (result.ok)
        setItems((current) =>
          (current ?? []).filter((item) => item.id !== pending.id)
        )
      else setError(result.error)
      setPending(null)
    } catch {
      setError("The upload could not be removed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  if (items === null && !error)
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />
        Loading uploads
      </div>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {items && items.length === 0 ? (
        <ScreenEmptyState
          className="h-full"
          images={COVER_IMAGES}
          title="No uploads yet"
          description="Images and videos you add as references in a generator are kept here."
          action={
            <Link
              href="/image"
              className="inline-flex h-9 items-center rounded-[10px] bg-white/10 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              Open a generator
            </Link>
          }
        />
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
          {(items ?? []).map((item) => (
            <li
              key={item.id}
              className="group relative overflow-hidden rounded-lg border border-white/5 bg-(--surface-bg)"
            >
              <div className="relative aspect-square">
                {item.kind === "image" ? (
                  <img
                    src={item.url}
                    alt={item.name ?? "Uploaded image"}
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 size-full object-cover"
                  />
                ) : item.kind === "video" ? (
                  <video
                    src={item.url}
                    muted
                    playsInline
                    preload="metadata"
                    className="absolute inset-0 size-full object-cover"
                    aria-label={item.name ?? "Uploaded video"}
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <AudioLines
                      aria-hidden
                      className="size-8 text-muted-foreground"
                    />
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 px-2.5 py-2">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-xs font-medium">
                    {item.name ?? "Untitled"}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {size(item.bytes)}
                  </span>
                </div>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete upload"
                        onClick={() => setPending(item)}
                      />
                    }
                  >
                    <Trash2 />
                  </TooltipTrigger>
                  <TooltipContent>Delete upload</TooltipContent>
                </Tooltip>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
      >
        <DialogContent size="xs">
          <DialogHeader>
            <DialogTitle>Delete this upload?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm leading-6 text-muted-foreground">
              It leaves your library and the reference pickers. Generations you
              already made with it keep their results.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void confirmDelete()}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
