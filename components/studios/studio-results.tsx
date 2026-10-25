"use client"

import Link from "next/link"
import { Download, FolderOpen } from "lucide-react"

import {
  GenerationTile,
  type CardAction,
} from "@/components/studio/generation-card"
import { buttonVariants } from "@/components/ui/button"
import type { RunRecord } from "@/lib/studio/history"
import { cn } from "@/lib/utils"

import type { StudioRunner } from "./use-studio-runner"

/** Extra rail actions for one finished output (e.g. "Use for shots"). */
export type ResultActions = (record: RunRecord, url: string) => CardAction[]

function generatingLabel(record: RunRecord): string {
  if (record.phase === "sending") return "Sending…"
  if (record.phase === "finishing") return "Finishing up…"
  return "Generating"
}

/**
 * The studio's results (decision 13.32): the newest runs of its models,
 * from the same library as every other generation, as GenerationTiles
 * (generating, failed and finished states, the lightbox, Download).
 */
export function StudioResults({
  runner,
  actions,
  title = "Your results",
}: {
  runner: StudioRunner
  actions?: ResultActions
  title?: string
}) {
  if (!runner.signedIn) return null
  const tiles = runner.results.flatMap((record) => {
    if (record.status !== "completed")
      return [{ key: record.id, record, url: null as string | null }]
    return record.urls.map((url, index) => ({
      key: `${record.id}:${index}`,
      record,
      url,
    }))
  })
  return (
    <section aria-labelledby="studio-results" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="studio-results"
          className="font-heading text-lg font-bold tracking-[-0.02em] uppercase"
        >
          {title}
        </h2>
        <Link
          href="/assets"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
        >
          <FolderOpen aria-hidden />
          Open library
        </Link>
      </div>
      {tiles.length ? (
        <ul className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map(({ key, record, url }) => (
            <li
              key={key}
              className="overflow-hidden rounded-xl"
              style={{ aspectRatio: record.aspect || 1 }}
            >
              {url ? (
                <GenerationTile
                  className="size-full"
                  src={record.surface === "image" ? url : undefined}
                  alt={record.prompt || record.modelLabel}
                  media={
                    record.surface === "video" ? (
                      <video
                        src={url}
                        muted
                        playsInline
                        preload="metadata"
                        className="absolute inset-0 size-full object-cover"
                      />
                    ) : undefined
                  }
                  generation={{
                    src: url,
                    mediaType: record.surface,
                    prompt: record.prompt,
                    model: record.modelLabel,
                    createdAt: record.createdAt,
                    settings: record.settings,
                    aspectRatio: record.aspect,
                  }}
                  actions={[
                    ...(actions?.(record, url) ?? []),
                    { id: "download", label: "Download", icon: Download },
                  ]}
                />
              ) : (
                <GenerationTile
                  className="size-full"
                  state={record.status === "running" ? "generating" : "failed"}
                  generatingLabel={generatingLabel(record)}
                  failureLabel={record.error}
                />
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-white/12 p-4 text-sm text-muted-foreground">
          Nothing yet. What you make here shows up here and in your library.
        </p>
      )}
    </section>
  )
}
