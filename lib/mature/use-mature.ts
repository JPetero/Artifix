"use client"

import { useCallback, useEffect, useState } from "react"

import { getMatureContentState, setMatureContent } from "./actions"
import type { MatureContentState } from "./actions"

/**
 * The signed-in viewer's mature content state, for the generator's content
 * settings (decision 13.31). Read once per page load and only when a model
 * with a gated setting is open; `null` while unknown (signed out, loading
 * or unreadable), which the panel treats as "not enabled".
 */

let cache: { viewerId: string; state: MatureContentState } | undefined
let inflight:
  { viewerId: string; promise: Promise<MatureContentState> } | undefined

function load(viewerId: string): Promise<MatureContentState> {
  if (inflight?.viewerId === viewerId) return inflight.promise
  const promise = getMatureContentState().then((result) => {
    if (!result.ok) throw new Error(result.error)
    cache = { viewerId, state: result.data }
    return result.data
  })
  inflight = { viewerId, promise }
  void promise
    .finally(() => {
      if (inflight?.promise === promise) inflight = undefined
    })
    .catch(() => undefined)
  return promise
}

export function useMatureContent(
  viewerId: string | null,
  wanted: boolean
): {
  state: MatureContentState | null
  pending: boolean
  error: string | null
  setOptIn: (on: boolean) => void
} {
  const cached = viewerId && cache?.viewerId === viewerId ? cache.state : null
  const [state, setState] = useState<MatureContentState | null>(cached)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!viewerId || !wanted) return
    let live = true
    load(viewerId)
      .then((next) => {
        if (live) setState(next)
      })
      .catch(() => {
        if (live) setState(null)
      })
    return () => {
      live = false
    }
  }, [viewerId, wanted])

  const setOptIn = useCallback(
    (on: boolean) => {
      if (!viewerId) return
      setPending(true)
      setError(null)
      void setMatureContent({ on })
        .then((result) => {
          if (!result.ok) {
            setError(result.error)
            return
          }
          cache = { viewerId, state: result.data }
          setState(result.data)
        })
        .finally(() => setPending(false))
    },
    [viewerId]
  )

  return {
    state: viewerId && wanted ? state : null,
    pending,
    error,
    setOptIn,
  }
}
