"use client"

import type { ReactNode } from "react"

import { modelLabel } from "@/lib/studios/fields"

import { StudioResults, type ResultActions } from "./studio-results"
import type { StudioRunner } from "./use-studio-runner"

/**
 * The working area of a studio page: the guided steps, an optional sticky
 * side panel (summary and Generate), then the results.
 */
export function StudioFrame({
  runner,
  aside,
  actions,
  children,
}: {
  runner: StudioRunner
  aside?: ReactNode
  actions?: ResultActions
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-8">
      {aside ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className="flex min-w-0 flex-col gap-4">{children}</div>
          <aside
            aria-label="Generate"
            className="flex flex-col gap-4 rounded-2xl border border-white/8 bg-(--panel-bg) p-4 lg:sticky lg:top-4"
          >
            {aside}
          </aside>
        </div>
      ) : (
        <div className="flex flex-col gap-4">{children}</div>
      )}
      <StudioResults runner={runner} actions={actions} />
    </div>
  )
}

/** "Runs on <model>": which catalog model a step submits to. */
export function RunsOn({ model, detail }: { model: string; detail?: string }) {
  return (
    <p className="text-xs leading-4 text-muted-foreground">
      Runs on{" "}
      <span className="font-medium text-foreground">{modelLabel(model)}</span>
      {detail ? ` · ${detail}` : null}
    </p>
  )
}

/** A short list of what a run will make, for the side panel. */
export function Summary({
  title,
  rows,
}: {
  title: string
  rows: readonly { label: string; value: string }[]
}) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="truncate text-right tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
