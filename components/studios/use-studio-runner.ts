"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useAuthGate } from "@/components/auth/auth-gate"
import type { Surface } from "@/generation/catalog"
import { watchGeneration } from "@/generation/poll"
import type { StudioRun } from "@/lib/studios/plane"
import { useRuns } from "@/lib/studio/use-runs"

/** Results a studio page shows (its models' newest runs). */
const RESULT_LIMIT = 12

export type StudioProgress = { label: string; sent: number; total: number }

/**
 * A studio page's generation controller over `useRuns` (decision 13.32):
 * one shared run list for every Generate button on the page, the newest
 * runs of the studio's models as its results, and multi-run submits (one
 * generation per scene). Runs go out back to back; when the plan's
 * concurrency refuses one, it is sent again once an earlier run of the same
 * batch has finished, so free plans get the whole set too.
 */
export function useStudioRunner(models: readonly string[], surface?: Surface) {
  const runs = useRuns(surface ? { surface } : {})
  const gate = useAuthGate()
  const submit = runs.submit
  const [progress, setProgress] = useState<StudioProgress | null>(null)
  // Which Generate button sent the last batch: only it shows the outcome.
  const [source, setSource] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const results = useMemo(
    () =>
      runs.records
        .filter((record) => models.includes(record.modelId))
        .slice(0, RESULT_LIMIT),
    [models, runs.records]
  )

  const submitAll = useCallback(
    async (
      batch: readonly StudioRun[],
      expectedCost: number | undefined,
      from: string
    ) => {
      setSource(from)
      const options = expectedCost !== undefined ? { expectedCost } : undefined
      const inFlight: string[] = []
      const total = batch.length
      setProgress({ label: batch[0]?.label ?? "", sent: 0, total })
      try {
        for (const [index, run] of batch.entries()) {
          if (!alive.current) return
          setProgress({ label: run.label, sent: index, total })
          let record = await submit(run.plane, options)
          if (!record && inFlight.length) {
            // Most likely the plan's limit on runs at once: wait for the
            // oldest run of this batch, then try this one again.
            await watchGeneration(inFlight.shift()!).catch(() => null)
            if (!alive.current) return
            record = await submit(run.plane, options)
          }
          if (!record) return
          inFlight.push(record.id)
        }
      } finally {
        if (alive.current) setProgress(null)
      }
    },
    [submit]
  )

  return {
    runs,
    results,
    submitAll,
    progress,
    source,
    signedIn: gate.signedIn,
    isAdmin: gate.viewer?.role === "admin",
  }
}

export type StudioRunner = ReturnType<typeof useStudioRunner>
