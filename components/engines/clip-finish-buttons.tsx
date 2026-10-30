"use client"

import { Loader2, Maximize2, Snail } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ClipFinish } from "@/lib/engines/clip-finish"

import { localStepLabel, type Engine } from "./use-engine"

/**
 * "Upscale to 1080p" and "Slow motion" for a made clip, on the Your PC
 * engine (decision 13.101). The finished clip replaces the clip's video and
 * also lands in the library; undo brings the old one back.
 */
export function ClipFinishButtons({
  engine,
  from,
  onFinish,
}: {
  engine: Engine
  from: string
  onFinish: (mode: ClipFinish) => Promise<void>
}) {
  const mine = engine.source === from
  const running = engine.run !== null
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs text-muted-foreground">
        Finish this clip on your PC (free)
      </span>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={running}
          onClick={() => void onFinish("upscale")}
        >
          <Maximize2 aria-hidden />
          Upscale to 1080p
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={running}
          onClick={() => void onFinish("slowmo")}
        >
          <Snail aria-hidden />
          Slow motion (2×)
        </Button>
      </div>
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
