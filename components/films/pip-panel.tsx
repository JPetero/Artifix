"use client"

import { useState } from "react"
import { PictureInPicture2, Trash2 } from "lucide-react"

import { SingleAssetField } from "@/components/studios/asset-field"
import { ChoiceChips, ToggleRow } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import {
  formatTime,
  LOGO_CORNERS,
  MAX_PIPS,
  MIN_CLIP_SECONDS,
  parsePips,
  type LogoCorner,
  type PipItem,
} from "@/lib/films/timeline"

/** How long a new item shows, seconds. */
const NEW_SECONDS = 3

const CORNERS: { value: LogoCorner; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
]

/**
 * Picture in picture (decision 13.134): videos or pictures over the film
 * for a while, a face cam or a reaction. Add one at the playhead, then set
 * its times, corner, size, shape and sound.
 */
export function PipPanel({
  items,
  time,
  length,
  onChange,
}: {
  items: readonly PipItem[]
  time: number
  length: number
  onChange: (items: PipItem[]) => void
}) {
  const [kind, setKind] = useState<"video" | "image">("video")
  const update = (id: string, change: Partial<PipItem>) =>
    onChange(
      parsePips(
        items.map((item) => {
          if (item.id !== id) return item
          const next = { ...item, ...change }
          // Times stay in the film with at least MIN_CLIP_SECONDS between,
          // so an edit never makes the item invalid (and dropped).
          const start = Math.max(
            0,
            Math.min(next.start, Math.max(0, length - MIN_CLIP_SECONDS))
          )
          const end = Math.min(
            Math.max(next.end, start + MIN_CLIP_SECONDS),
            Math.max(length, start + MIN_CLIP_SECONDS)
          )
          return { ...next, start, end }
        })
      )
    )

  return (
    <div className="flex flex-col gap-3 border-t border-white/8 pt-3">
      <span className="flex items-center gap-1.5 text-sm font-semibold">
        <PictureInPicture2 aria-hidden className="size-4" />
        Picture in picture
      </span>
      {items.map((item, index) => (
        <div
          key={item.id}
          className="flex flex-col gap-2 rounded-lg border border-white/8 p-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">
              {index + 1}. {item.kind === "video" ? "Video" : "Picture"},{" "}
              {formatTime(item.start)}–{formatTime(item.end)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Remove picture in picture ${index + 1}`}
              onClick={() => onChange(items.filter((i) => i.id !== item.id))}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            {(["start", "end"] as const).map((edge) => (
              <label key={edge} className="flex items-center gap-2">
                <span className="text-muted-foreground">
                  {edge === "start" ? "From (s)" : "Until (s)"}
                </span>
                <input
                  type="number"
                  min={0}
                  max={length}
                  step={0.1}
                  value={item[edge]}
                  onChange={(event) => {
                    const value = Number(event.target.value)
                    if (Number.isFinite(value))
                      update(item.id, { [edge]: value })
                  }}
                  className="w-20 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 tabular-nums"
                />
              </label>
            ))}
          </div>
          <ChoiceChips
            label="Corner"
            options={CORNERS}
            value={item.corner}
            onChange={(corner) =>
              update(item.id, {
                corner: (LOGO_CORNERS as readonly string[]).includes(corner)
                  ? (corner as LogoCorner)
                  : item.corner,
              })
            }
          />
          <label className="flex items-center gap-3 text-sm">
            <span className="w-20 shrink-0 text-muted-foreground">Size</span>
            <input
              type="range"
              min={20}
              max={60}
              value={Math.round(item.size * 100)}
              onChange={(event) =>
                update(item.id, { size: Number(event.target.value) / 100 })
              }
              className="w-full accent-white"
            />
            <span className="w-10 text-right tabular-nums">
              {Math.round(item.size * 100)}%
            </span>
          </label>
          <ChoiceChips
            label="Shape"
            options={[
              { value: "rect", label: "Rectangle" },
              { value: "circle", label: "Circle" },
            ]}
            value={item.shape}
            onChange={(shape) =>
              update(item.id, { shape: shape === "circle" ? "circle" : "rect" })
            }
          />
          {item.kind === "video" ? (
            <ToggleRow
              label="Play its sound"
              checked={item.sound}
              onChange={(sound) => update(item.id, { sound })}
            />
          ) : null}
        </div>
      ))}
      {items.length < MAX_PIPS ? (
        <div className="flex flex-col gap-2">
          <ChoiceChips
            label="Add"
            options={[
              { value: "video", label: "A video" },
              { value: "image", label: "A picture" },
            ]}
            value={kind}
            onChange={(value) => setKind(value === "image" ? "image" : "video")}
          />
          <SingleAssetField
            label={`Add at ${formatTime(time)}`}
            kind={kind}
            hint="Shows for 3 s from the playhead; change its times after"
            value={null}
            onChange={(next) => {
              if (!next) return
              const start = Math.max(
                0,
                Math.min(time, Math.max(0, length - MIN_CLIP_SECONDS))
              )
              onChange(
                parsePips([
                  ...items,
                  {
                    id: crypto.randomUUID(),
                    url: next.url,
                    kind,
                    start,
                    end: Math.min(length, start + NEW_SECONDS),
                    corner: "bottom-right",
                    size: 0.35,
                    shape: "rect",
                    sound: false,
                  },
                ])
              )
            }}
          />
        </div>
      ) : null}
      {!items.length ? (
        <span className="text-xs text-muted-foreground">
          Put a face cam, a reaction or a product shot over the film for a
          while.
        </span>
      ) : null}
    </div>
  )
}
