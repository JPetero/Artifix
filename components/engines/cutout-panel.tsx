"use client"

import { useEffect, useState } from "react"
import { Eraser, Loader2 } from "lucide-react"

import { ChoiceSelect } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"

import { localStepLabel, type Engine } from "./use-engine"

/**
 * Remove background on the Your PC engine (decision 13.111): pick one of
 * the pictures; BiRefNet cuts the subject out on the user's GPU and the
 * transparent PNG is added beside the original (which stays).
 */
export function CutoutPanel({
  engine,
  images,
  from,
  onCutout,
}: {
  engine: Engine
  images: readonly { url: string; label: string }[]
  from: string
  onCutout: (url: string) => void
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const { loadFeatures } = engine
  const local = engine.engine === "local"
  useEffect(() => {
    if (local) void loadFeatures()
  }, [local, loadFeatures])
  if (!local || !images.length) return null
  // Greyed out with the reason when the engine cannot run it (13.121).
  const feature = engine.features?.find((f) => f.id === "cutout") ?? null
  const off = feature !== null && !feature.ok
  const url = images.some((image) => image.url === picked)
    ? picked!
    : images[0]!.url
  const mine = engine.source === from
  const running = engine.run !== null
  const cut = async () => {
    const outcome = await engine.cutout(url, "Background removed", from)
    if (outcome.url) onCutout(outcome.url)
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/8 p-3">
      <span className="text-sm font-semibold">Remove background (free)</span>
      <div className="flex flex-wrap items-end gap-3">
        {images.length > 1 ? (
          <div className="min-w-40 flex-1">
            <ChoiceSelect
              label="Picture"
              options={images.map((image, i) => ({
                value: image.url,
                label: image.label || `Picture ${i + 1}`,
              }))}
              value={url}
              onChange={setPicked}
            />
          </div>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          disabled={running || off}
          onClick={() => void cut()}
        >
          <Eraser aria-hidden />
          Remove background
        </Button>
      </div>
      <span className="text-xs text-muted-foreground">
        {off
          ? feature.missing
          : "Runs BiRefNet on your PC. The cut-out is added as a new picture; the original stays."}
      </span>
      {mine && engine.run ? (
        <div className="flex flex-wrap items-center gap-2">
          <Loader2 aria-hidden className="size-4 animate-spin" />
          <span role="status" className="text-xs">
            {localStepLabel(engine.run.step)}
          </span>
          <Button variant="ghost" size="sm" onClick={engine.cancelLocal}>
            Cancel
          </Button>
        </div>
      ) : null}
      {mine && engine.error?.source === from ? (
        <p role="alert" className="text-xs text-[#ff8a8a]">
          {engine.error.text}
        </p>
      ) : null}
    </div>
  )
}
