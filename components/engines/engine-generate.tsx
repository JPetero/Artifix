/* eslint-disable @next/next/no-img-element -- results are served from our own storage; no image proxy. */
"use client"

import { useId } from "react"
import { Cpu, Loader2, X } from "lucide-react"

import type { CardAction } from "@/components/studio/generation-card"
import { GenerateBar } from "@/components/studios/generate-bar"
import { RunsOn } from "@/components/studios/studio-frame"
import type { StudioRunner } from "@/components/studios/use-studio-runner"
import { Button } from "@/components/ui/button"
import type { StudioBuild } from "@/lib/studios/plane"

import { localStepLabel, type Engine } from "./use-engine"

/**
 * Generate on the chosen engine (decision 13.81): Artifix cloud is the
 * studios' GenerateBar (price, credits, sign-in); Your PC sends the build's
 * planes to the user's ComfyUI one after another (portrait options, a
 * character sheet, 13.142), shows progress and can cancel; an error or a
 * cancel stops the rest.
 */
export function EngineGenerate({
  runner,
  engine,
  build,
  label,
  surface,
  aspect,
  note,
}: {
  runner: StudioRunner
  engine: Engine
  build: StudioBuild
  label: string
  surface: "image" | "video"
  aspect: string
  note?: string
}) {
  const id = useId()
  if (engine.engine !== "local")
    return (
      <GenerateBar runner={runner} build={build} label={label} note={note} />
    )

  const first = build.runs[0]
  const mine = engine.source === id
  const busy = engine.run !== null
  const error = mine ? engine.error?.text : null
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={async () => {
            for (const run of build.runs) {
              const outcome = await engine.runLocal(
                run.plane,
                surface,
                aspect,
                run.label,
                id
              )
              if (outcome.error) break
            }
          }}
          disabled={!first || busy}
        >
          {busy && mine ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <Cpu aria-hidden />
          )}
          {build.runs.length > 1
            ? `${label} on your PC (${build.runs.length})`
            : `${label} on your PC`}
          <span className="text-xs font-normal opacity-70">Free</span>
        </Button>
        {busy && mine ? (
          <Button variant="ghost" size="sm" onClick={engine.cancelLocal}>
            <X aria-hidden />
            Cancel
          </Button>
        ) : null}
      </div>
      <p
        role={error || build.error ? "alert" : "status"}
        className={
          error || (build.error && !busy)
            ? "text-xs text-[#ff8a8a]"
            : "text-xs text-muted-foreground"
        }
      >
        {busy && mine && engine.run
          ? localStepLabel(engine.run.step)
          : (error ?? build.error ?? note ?? "")}
      </p>
    </div>
  )
}

/** What Your PC made on this page, with the page's actions on each. */
export function LocalResults({
  engine,
  actions,
}: {
  engine: Engine
  actions: (kind: "image" | "video", url: string) => CardAction[]
}) {
  if (!engine.results.length) return null
  return (
    <section aria-label="Made on your PC" className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Made on your PC</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {engine.results.map((result) => (
          <li
            key={result.id}
            className="flex flex-col gap-2 rounded-xl bg-white/[0.03] p-2"
          >
            {result.kind === "video" ? (
              <video
                src={result.url}
                controls
                playsInline
                preload="metadata"
                className="aspect-[3/4] w-full rounded-lg bg-black object-cover"
              />
            ) : (
              <img
                src={result.url}
                alt={result.label}
                loading="lazy"
                className="aspect-[3/4] w-full rounded-lg object-cover"
              />
            )}
            <span className="truncate px-1 text-xs text-muted-foreground">
              {result.label}
            </span>
            <div className="flex flex-col gap-1">
              {actions(result.kind, result.url).map((action) => {
                const Icon = action.icon
                return (
                  <Button
                    key={action.id}
                    variant="outline"
                    size="sm"
                    className="justify-start"
                    onClick={action.onSelect}
                  >
                    {Icon ? <Icon aria-hidden /> : null}
                    <span className="truncate">{action.label}</span>
                  </Button>
                )
              })}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * "Runs on …" for the chosen engine: the catalog model on Artifix cloud,
 * or the open model the user's PC runs (decision 13.81).
 */
export function EngineRunsOn({
  engine,
  model,
  surface,
  detail,
}: {
  engine: Engine
  model: string
  surface: "image" | "video"
  detail?: string
}) {
  if (engine.engine !== "local")
    return <RunsOn model={model} {...(detail ? { detail } : {})} />
  return (
    <p className="text-xs leading-4 text-muted-foreground">
      Runs on <span className="font-medium text-foreground">your PC</span>
      {surface === "video"
        ? " · Wan 2.2 5B"
        : " · Z-Image, or Qwen Image Edit from the first reference"}
    </p>
  )
}
