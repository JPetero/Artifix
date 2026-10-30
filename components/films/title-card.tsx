"use client"

import { useState } from "react"
import { Loader2, Type } from "lucide-react"

import { ChoiceChips } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import { EXPORT_SIZES } from "@/lib/films/export"
import { emptyClip, type Film, type FilmClip } from "@/lib/films/model"
import {
  TITLE_CARD_BACKGROUNDS,
  TITLE_CARD_SECONDS,
  withTitleCard,
  type TitleCardBackground,
} from "@/lib/films/smart-edit"
import { TEXT_MAX } from "@/lib/films/timeline"
import { uploadAsset } from "@/lib/studio/uploads"

/**
 * Title cards (decision 13.139): a coloured still with the film's title,
 * at its start or end. The background is drawn here and saved to the
 * library; the title is an ordinary caption over it, so it stays editable.
 */
export function TitleCardMaker({
  film,
  total,
  edit,
  onDone,
}: {
  film: Film
  total: number
  edit: (change: (current: Film) => Film) => void
  onDone: (message: string) => void
}) {
  const [title, setTitle] = useState(film.title)
  const [background, setBackground] = useState<TitleCardBackground>("black")
  const [at, setAt] = useState<"start" | "end">("start")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const add = async () => {
    const text = title.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX)
    if (!text) return
    setBusy(true)
    setError(null)
    try {
      const look = TITLE_CARD_BACKGROUNDS[background]
      const size = EXPORT_SIZES[film.aspect]
      const canvas = document.createElement("canvas")
      canvas.width = size.width
      canvas.height = size.height
      const ctx = canvas.getContext("2d")
      if (!ctx) throw new Error("This browser cannot draw the card.")
      const fill = ctx.createLinearGradient(0, 0, size.width, size.height)
      fill.addColorStop(0, look.from)
      fill.addColorStop(1, look.to)
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, size.width, size.height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png")
      )
      if (!blob) throw new Error("This browser cannot draw the card.")
      const item = await uploadAsset(
        new File([blob], "title-card.png", { type: "image/png" })
      )
      const clip: FilmClip = {
        ...emptyClip(crypto.randomUUID()),
        scene: `Title card: ${text}`,
        frameUrl: item.src,
        still: "hold" as const,
        duration: TITLE_CARD_SECONDS,
      }
      const caption = {
        id: crypto.randomUUID(),
        text,
        start: 0,
        end: TITLE_CARD_SECONDS,
        position: "center" as const,
        style: "title" as const,
        animation: "pop" as const,
        ...(look.text === "black" ? { color: "black" as const } : {}),
      }
      edit((current) =>
        withTitleCard(current, { clip, title: caption }, at, total)
      )
      onDone(
        at === "start"
          ? "Title card added at the start; everything after moved 3 s later."
          : "Title card added at the end."
      )
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not add the card."
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <span className="text-sm font-semibold">Title card</span>
      <input
        aria-label="Title"
        value={title}
        maxLength={TEXT_MAX}
        onChange={(event) => setTitle(event.target.value)}
        className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1.5 text-sm"
      />
      <ChoiceChips
        label="Background"
        options={[
          { value: "black", label: "Black" },
          { value: "white", label: "White" },
          { value: "night", label: "Night" },
          { value: "sunset", label: "Sunset" },
        ]}
        value={background}
        onChange={(value) =>
          setBackground(
            value in TITLE_CARD_BACKGROUNDS
              ? (value as TitleCardBackground)
              : "black"
          )
        }
      />
      <ChoiceChips
        label="Where"
        options={[
          { value: "start", label: "Opening" },
          { value: "end", label: "Closing" },
        ]}
        value={at}
        onChange={(value) => setAt(value === "end" ? "end" : "start")}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onClick={() => void add()}
          disabled={busy || !title.trim()}
        >
          {busy ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <Type aria-hidden />
          )}
          Add title card
        </Button>
        <span className="text-xs text-muted-foreground">
          A {TITLE_CARD_SECONDS} s card; the title is a caption you can edit.
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </div>
  )
}
