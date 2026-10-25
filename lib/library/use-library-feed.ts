"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { unwatchGeneration, watchGeneration } from "@/generation/poll"
import { settleRun } from "@/lib/studio/generation-status"

import { listLibraryGenerations } from "./actions"
import type { LibraryFilter, LibraryRecord } from "./types"

const UNAVAILABLE = "Your library is unavailable right now."

/**
 * The Assets / project feed controller. It pages through the user's
 * generations with the filter applied on the server (one surface, one
 * project), keeps watching runs still in flight through the shared status
 * poller (generation/poll.ts, never a server action), and applies the
 * library's changes optimistically. The filter is fixed for a mount: the
 * screen remounts the feed (a React `key`) when it changes. The studio's
 * `useRuns` stays the generator pages' controller; both read the same
 * MongoDB history.
 */
export function useLibraryFeed(filter: LibraryFilter) {
  const { surface, projectId } = filter
  const [records, setRecords] = useState<LibraryRecord[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const loadingRef = useRef(false)
  const watched = useRef(new Set<string>())
  const alive = useRef(true)

  const watch = useCallback((record: LibraryRecord) => {
    if (record.status !== "running" || watched.current.has(record.id)) return
    watched.current.add(record.id)
    watchGeneration(record.id)
      .then((item) => {
        if (!alive.current) return
        const patch = settleRun(item)
        setRecords((current) =>
          current.map((r) => (r.id === record.id ? { ...r, ...patch } : r))
        )
      })
      .catch(() => {
        // The generation is gone (deleted elsewhere): drop its tile.
        if (alive.current)
          setRecords((current) => current.filter((r) => r.id !== record.id))
      })
      .finally(() => watched.current.delete(record.id))
  }, [])

  const append = useCallback(
    (page: LibraryRecord[]) => {
      setRecords((current) => {
        const ids = new Set(current.map((r) => r.id))
        return [...current, ...page.filter((r) => !ids.has(r.id))]
      })
      for (const record of page) watch(record)
    },
    [watch]
  )

  useEffect(() => {
    alive.current = true
    const ids = watched.current
    listLibraryGenerations({
      ...(surface ? { surface } : {}),
      ...(projectId ? { projectId } : {}),
    })
      .then((result) => {
        if (!alive.current) return
        if (!result.ok) {
          setError(result.error)
          return
        }
        append(result.data.records)
        setNextCursor(result.data.nextCursor)
      })
      .catch(() => {
        if (alive.current) setError(UNAVAILABLE)
      })
      .finally(() => {
        if (alive.current) setLoaded(true)
      })
    return () => {
      alive.current = false
      for (const id of ids) unwatchGeneration(id)
      ids.clear()
    }
  }, [append, projectId, surface])

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingRef.current) return
    loadingRef.current = true
    setLoadingMore(true)
    try {
      const result = await listLibraryGenerations({
        cursor: nextCursor,
        ...(surface ? { surface } : {}),
        ...(projectId ? { projectId } : {}),
      })
      if (!alive.current) return
      if (!result.ok) setError(result.error)
      else {
        append(result.data.records)
        setNextCursor(result.data.nextCursor)
      }
    } catch {
      if (alive.current) setError(UNAVAILABLE)
    } finally {
      loadingRef.current = false
      if (alive.current) setLoadingMore(false)
    }
  }, [append, nextCursor, projectId, surface])

  /** Patches records by id (publish state, project) without a reload. */
  const patch = useCallback(
    (ids: readonly string[], change: Partial<LibraryRecord>) => {
      const set = new Set(ids)
      setRecords((current) =>
        current.map((r) => (set.has(r.id) ? { ...r, ...change } : r))
      )
    },
    []
  )

  /** Drops records from this view (deleted, or moved out of the project). */
  const drop = useCallback((ids: readonly string[]) => {
    const set = new Set(ids)
    setRecords((current) => current.filter((r) => !set.has(r.id)))
  }, [])

  /** Puts records back after a refused change, newest first. */
  const restore = useCallback((rows: readonly LibraryRecord[]) => {
    setRecords((current) => {
      const ids = new Set(current.map((r) => r.id))
      return [...current, ...rows.filter((r) => !ids.has(r.id))].sort(
        (a, b) => b.createdAt - a.createdAt
      )
    })
  }, [])

  return {
    records,
    loaded,
    error,
    setError,
    hasMore: nextCursor !== null,
    loadingMore,
    loadMore,
    patch,
    drop,
    restore,
  }
}
