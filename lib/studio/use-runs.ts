"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import {
  cancelGeneration,
  submitGeneration,
  type SubmitGenerationOptions,
} from "@/generation/actions"
import { getModel } from "@/generation/catalog"
import type { GenerationPlane, Surface } from "@/generation/catalog"
import { stopWatching, watchGeneration } from "@/generation/poll"

import { ActionError, unwrap, type ActionDetails } from "./action-result"
import { deleteGeneration, listGenerations } from "./actions"
import { settleRun } from "./generation-status"
import { aspectFromSettings, RUN_MESSAGES, type RunRecord } from "./history"
import { createSubmitGate } from "./submit-gate"

/**
 * The studio's generation controller: submits planes through the server
 * action, loads the user's history from MongoDB page by page, and watches
 * every run in flight, including ones from before a reload, by generation id
 * through GET /api/generations/status (generation/poll.ts). Webhooks and the
 * reconciler move runs along on the server, which writes every submit and
 * status change, so nothing is saved from here.
 *
 * `surface` (optional) loads one surface's history only, as a generator
 * page shows; every surface when absent.
 */
export type UseRunsOptions = { surface?: Surface }

/** `submit`'s second argument: a project id (the original form) or options. */
export type SubmitRunOptions = SubmitGenerationOptions

/** The last failure, with the action's code and details when it had them. */
export type RunFailure = {
  message: string
  code?: string
  details?: ActionDetails
}

function failureOf(caught: unknown): RunFailure {
  if (caught instanceof ActionError)
    return {
      message: caught.message,
      ...(caught.code ? { code: caught.code } : {}),
      ...(caught.details ? { details: caught.details } : {}),
    }
  return { message: caught instanceof Error ? caught.message : String(caught) }
}

export function useRuns(options: UseRunsOptions = {}) {
  const { surface } = options
  const [records, setRecords] = useState<RunRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [failure, setFailure] = useState<RunFailure | null>(null)
  const error = failure?.message ?? null
  const setError = useCallback(
    (message: string | null) => setFailure(message ? { message } : null),
    []
  )
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  // One submit at a time: a press while one is being sent is ignored.
  const [gate] = useState(createSubmitGate)
  const [submitting, setSubmitting] = useState(false)
  const recordsRef = useRef<RunRecord[]>([])
  const loadingMoreRef = useRef(false)

  useEffect(() => {
    recordsRef.current = records
  }, [records])

  const update = useCallback((id: string, patch: Partial<RunRecord>) => {
    setRecords((current) =>
      current.map((r) => (r.id === id ? { ...r, ...patch } : r))
    )
  }, [])

  // Every run in flight is tracked by generation id, a `pending_submit` one
  // too: the server settles it (resubmit or refund) and the poll sees that.
  const watch = useCallback(
    (record: RunRecord) => {
      watchGeneration(record.id, (item) => {
        // Sending → generating → finishing up; re-render only on a change.
        const current = recordsRef.current.find((r) => r.id === record.id)
        if (current && current.phase !== item.phase)
          update(record.id, { phase: item.phase })
      })
        .then((item) =>
          update(record.id, { ...settleRun(item), phase: undefined })
        )
        .catch((caught: unknown) => {
          update(record.id, {
            status: "failed",
            error: caught instanceof Error ? caught.message : String(caught),
          })
        })
    },
    [update]
  )

  /** Appends older records, skipping any already shown, and resumes their polls. */
  const append = useCallback(
    (page: RunRecord[]) => {
      const known = new Set(recordsRef.current.map((r) => r.id))
      const fresh = page.filter((r) => !known.has(r.id))
      setRecords((current) => {
        const ids = new Set(current.map((r) => r.id))
        return [...current, ...fresh.filter((r) => !ids.has(r.id))]
      })
      for (const record of fresh) if (record.status === "running") watch(record)
    },
    [watch]
  )

  useEffect(() => {
    let alive = true
    listGenerations(surface ? { surface } : {})
      .then(unwrap)
      .then((page) => {
        if (!alive) return
        append(page.records)
        setNextCursor(page.nextCursor)
      })
      .catch((caught: unknown) => {
        if (alive) setFailure(failureOf(caught))
      })
      .finally(() => {
        if (alive) setLoaded(true)
      })
    return () => {
      alive = false
      stopWatching()
    }
  }, [append, surface])

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMoreRef.current) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const page = unwrap(
        await listGenerations({
          cursor: nextCursor,
          ...(surface ? { surface } : {}),
        })
      )
      append(page.records)
      setNextCursor(page.nextCursor)
    } catch (caught) {
      setFailure(failureOf(caught))
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [append, nextCursor, surface])

  /**
   * Submits a plane. The second argument is a project id (the original
   * form) or options: `projectId`, `expectedCost` (the price shown) and
   * `presetId` (the effect's slug). A failure keeps the action's code and
   * details (`lastErrorCode`, `lastErrorDetails`).
   */
  const submit = useCallback(
    async (
      plane: GenerationPlane,
      projectOrOptions?: string | SubmitRunOptions
    ): Promise<RunRecord | null> =>
      gate.run(async () => {
        setSubmitting(true)
        setFailure(null)
        const model = getModel(plane.model)
        const opts: SubmitRunOptions =
          typeof projectOrOptions === "string"
            ? { projectId: projectOrOptions }
            : (projectOrOptions ?? {})
        const projectId = opts.projectId || undefined
        const sent: SubmitGenerationOptions = {
          ...(projectId ? { projectId } : {}),
          ...(opts.expectedCost !== undefined
            ? { expectedCost: opts.expectedCost }
            : {}),
          ...(opts.presetId ? { presetId: opts.presetId } : {}),
        }
        try {
          const submitted = unwrap(
            await submitGeneration(
              plane,
              Object.keys(sent).length ? sent : undefined
            )
          )
          const record: RunRecord = {
            id: submitted.generationId,
            requestId: submitted.requestId,
            surface: model.surface,
            modelId: model.id,
            modelLabel: model.label,
            prompt: plane.prompt.text,
            settings: plane.settings,
            ...(projectId ? { projectId } : {}),
            aspect: aspectFromSettings(plane.settings),
            status: "running",
            ...(submitted.status === "pending_submit"
              ? { phase: "sending" as const }
              : {}),
            urls: [],
            createdAt: submitted.createdAt,
          }
          setRecords((current) => [record, ...current])
          watch(record)
          return record
        } catch (caught) {
          setFailure(failureOf(caught))
          return null
        } finally {
          setSubmitting(false)
        }
      }),
    [gate, watch]
  )

  const cancel = useCallback(
    async (id: string) => {
      const record = records.find((r) => r.id === id)
      if (!record || record.status !== "running") return
      try {
        // A platform cancel (POST cancel_url), never "stop polling".
        const canceled = unwrap(await cancelGeneration({ id }))
        // Only a tile still running becomes Canceled: a status round may have
        // settled it while the cancel waited in Next's action queue.
        setRecords((current) =>
          current.map((r) =>
            r.id === id && r.status === "running"
              ? {
                  ...r,
                  status: "failed",
                  error: canceled.error ?? RUN_MESSAGES.canceled,
                }
              : r
          )
        )
      } catch (caught) {
        setFailure(failureOf(caught))
      }
    },
    [records]
  )

  /** Optimistic: the tile goes now and comes back if the server refuses. */
  const remove = useCallback((id: string) => {
    const record = recordsRef.current.find((r) => r.id === id)
    if (!record) return
    setRecords((current) => current.filter((r) => r.id !== id))
    deleteGeneration(id)
      .then(unwrap)
      .catch((caught: unknown) => {
        setRecords((current) =>
          current.some((r) => r.id === id)
            ? current
            : [...current, record].sort((a, b) => b.createdAt - a.createdAt)
        )
        setFailure(failureOf(caught))
      })
  }, [])

  // Runs in flight lock Generate and the Cancel CTA reaches them. One whose
  // submit outcome is still unclear has no request id yet; its Cancel says so.
  const running = records.filter((r) => r.status === "running")
  const hasMore = nextCursor !== null

  return {
    records,
    running,
    loaded,
    error,
    // Backward-compatible additions: the last failure's code ("INSUFFICIENT_CREDITS",
    // "PRICE_CHANGED"…) and numbers, from the action's result.
    lastErrorCode: failure?.code ?? null,
    lastErrorDetails: failure?.details ?? null,
    lastError: failure,
    submit,
    // Backward-compatible addition: a submit is being sent (Generate waits).
    submitting,
    cancel,
    remove,
    setError,
    // Backward-compatible additions for UserGenerations' infinite scroll.
    hasMore,
    loadingMore,
    loadMore,
  }
}
