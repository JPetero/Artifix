"use client"

import { useEffect, useState, type ComponentType } from "react"
import {
  Crop,
  Eraser,
  Loader2,
  Maximize2,
  RefreshCw,
  Repeat,
  Rewind,
  Snail,
  Vibrate,
  Wrench,
} from "lucide-react"

import { ChoiceChips } from "@/components/studios/controls"
import { Button } from "@/components/ui/button"
import {
  VIDEO_BACKGROUNDS,
  type VideoBackground,
} from "@/lib/engines/comfy-browser"
import type { ClipFinish } from "@/lib/engines/clip-finish"
import type { EngineFeature } from "@/lib/engines/features"

import { localStepLabel, type Engine } from "./use-engine"

/**
 * Clip tools on the Your PC engine (decisions 13.101, 13.112, 13.118,
 * 13.120, 13.123; laid out in 13.121): upscale, slow motion, reframe,
 * stabilise, reverse, boomerang and a new background, each a card saying what it does. A tool the engine
 * cannot run yet (from its feature list, 13.116) is greyed out with the
 * reason. The finished clip replaces the clip's video and also lands in
 * the library; undo brings the old one back.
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
  onReverse,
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
  onReverse: (mode: "reverse" | "boomerang") => Promise<void>
}) {
  const [background, setBackground] = useState<VideoBackground>(
    placeUrl ? "image" : "green"
  )
  const { loadFeatures } = engine
  useEffect(() => {
    void loadFeatures()
  }, [loadFeatures])
  const mine = engine.source === from
  const running = engine.run !== null
  const chosen = background === "image" && !placeUrl ? "green" : background
  const status = (id: EngineFeature["id"]) =>
    engine.features?.find((feature) => feature.id === id) ?? null

  const tools: {
    id: EngineFeature["id"]
    icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>
    name: string
    does: string
    run: () => Promise<void>
  }[] = [
    {
      id: "upscale",
      icon: Maximize2,
      name: "Upscale to 1080p",
      does: "Sharper frames, same length and sound.",
      run: () => onFinish("upscale"),
    },
    {
      id: "slowmo",
      icon: Snail,
      name: "Slow motion (2×)",
      does: "New frames in between; twice as long, no sound.",
      run: () => onFinish("slowmo"),
    },
    {
      id: "reframe",
      icon: Crop,
      name: `Reframe to ${aspect}`,
      does: "Crops to the film's shape, following the person.",
      run: onReframe,
    },
    {
      id: "stabilize",
      icon: Vibrate,
      name: "Stabilize",
      does: "Steadies shaky footage, keeps the sound.",
      run: onStabilize,
    },
    {
      id: "reverse",
      icon: Rewind,
      name: "Reverse",
      does: "Plays the clip backwards, sound too.",
      run: () => onReverse("reverse"),
    },
    {
      id: "reverse",
      icon: Repeat,
      name: "Boomerang",
      does: "Forward, then back: twice as long.",
      run: () => onReverse("boomerang"),
    },
  ]
  const backgroundStatus = status("video-cutout")

  return (
    <section
      aria-label="Clip tools on your PC"
      className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Wrench aria-hidden className="size-4" />
          Clip tools · your PC, free
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Check what your PC can run again"
          onClick={() => void engine.loadFeatures(true)}
        >
          <RefreshCw aria-hidden />
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {tools.map((tool) => {
          const feature = status(tool.id)
          const off = feature !== null && !feature.ok
          const Icon = tool.icon
          return (
            <div
              key={tool.name}
              className={`flex flex-col gap-1.5 rounded-lg border border-white/8 p-2.5 ${off ? "opacity-60" : ""}`}
            >
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                disabled={running || off}
                onClick={() => void tool.run()}
              >
                <Icon aria-hidden />
                {tool.name}
              </Button>
              <span className="text-xs text-muted-foreground">
                {off ? feature.missing : tool.does}
              </span>
            </div>
          )
        })}
      </div>
      <div
        className={`flex flex-col gap-2 rounded-lg border border-white/8 p-2.5 ${backgroundStatus && !backgroundStatus.ok ? "opacity-60" : ""}`}
      >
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
            disabled={
              running || (backgroundStatus !== null && !backgroundStatus.ok)
            }
            onClick={() => void onBackground(chosen)}
          >
            <Eraser aria-hidden />
            Replace background
          </Button>
        </div>
        <span className="text-xs text-muted-foreground">
          {backgroundStatus && !backgroundStatus.ok
            ? backgroundStatus.missing
            : "BiRefNet finds the people and things in every frame and puts them on the new background. The sound stays."}
        </span>
      </div>
      {mine && engine.run ? (
        <div className="flex flex-wrap items-center gap-2">
          <Loader2 aria-hidden className="size-4 animate-spin" />
          <span role="status" className="text-xs">
            {engine.run.label}: {localStepLabel(engine.run.step)}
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
    </section>
  )
}
