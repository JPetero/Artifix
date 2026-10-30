"use client"

import { useState } from "react"
import { Crop, Eraser, Loader2, Maximize2, Snail, Vibrate } from "lucide-react"

import { ChoiceChips } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import {
  VIDEO_BACKGROUNDS,
  type VideoBackground,
} from "@/lib/engines/comfy-browser"
import type { ClipFinish } from "@/lib/engines/clip-finish"

import { localStepLabel, type Engine } from "./use-engine"

/**
 * "Upscale to 1080p", "Slow motion", "Reframe", "Stabilize" and "Replace
 * background" for a made clip, on the Your PC engine (decisions 13.101,
 * 13.112, 13.118, 13.120). The finished clip
 * replaces the clip's video and also lands in the library; undo brings the
 * old one back.
 */
export function ClipFinishButtons({
  engine,
  from,
  onFinish,
  placeUrl,
  onBackground,
  aspect,
  onReframe,
  onStabilize,
}: {
  engine: Engine
  from: string
  onFinish: (mode: ClipFinish) => Promise<void>
  /** The clip's Cast location picture, offered as a new background. */
  placeUrl: string | null
  onBackground: (background: VideoBackground) => Promise<void>
  /** The film's shape, offered for reframing (13.118). */
  aspect: string
  onReframe: () => Promise<void>
  onStabilize: () => Promise<void>
}) {
  const [background, setBackground] = useState<VideoBackground>(
    placeUrl ? "image" : "green"
  )
  const mine = engine.source === from
  const running = engine.run !== null
  const chosen = background === "image" && !placeUrl ? "green" : background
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
        <Button
          variant="outline"
          size="sm"
          disabled={running}
          onClick={() => void onReframe()}
        >
          <Crop aria-hidden />
          Reframe to {aspect}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={running}
          onClick={() => void onStabilize()}
        >
          <Vibrate aria-hidden />
          Stabilize
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <ChoiceChips
          label="New background"
          options={[
            ...(placeUrl
              ? [{ value: "image", label: "The clip's place" }]
              : []),
            { value: "green", label: "Green screen" },
            { value: "blur", label: "Blur" },
            { value: "black", label: "Black" },
            { value: "white", label: "White" },
          ]}
          value={chosen}
          onChange={(value) =>
            setBackground(
              (VIDEO_BACKGROUNDS as readonly string[]).includes(value)
                ? (value as VideoBackground)
                : "green"
            )
          }
        />
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={running}
            onClick={() => void onBackground(chosen)}
          >
            <Eraser aria-hidden />
            Replace background
          </Button>
        </div>
        <span className="text-xs text-muted-foreground">
          BiRefNet finds the people and things in every frame and puts them on
          the new background. The sound stays.
        </span>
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
