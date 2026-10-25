"use client"

import { useEffect, useMemo, useState } from "react"

import type { SettingLookups } from "@/components/studio/settings-dialog"
import type { LookupOption } from "@/generation/lookup-items"

type LookupState =
  | { status: "loading" }
  | { status: "ready"; options: LookupOption[] }
  | { status: "error"; message: string }

/** One fetch per list per page load; a failed list is retried on the next mount. */
const loaded = new Map<string, Promise<LookupState>>()

async function fetchLookup(source: string): Promise<LookupState> {
  try {
    const response = await fetch(`/api/lookups/${encodeURIComponent(source)}`, {
      credentials: "same-origin",
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const message =
        body && typeof body === "object" && "error" in body
          ? String((body as { error: unknown }).error)
          : "These options are unavailable right now."
      return { status: "error", message }
    }
    const options =
      body && typeof body === "object" && "options" in body
        ? (body as { options: unknown }).options
        : undefined
    return {
      status: "ready",
      options: Array.isArray(options) ? (options as LookupOption[]) : [],
    }
  } catch {
    return { status: "error", message: "Could not load these options." }
  }
}

function load(source: string): Promise<LookupState> {
  let pending = loaded.get(source)
  if (!pending) {
    pending = fetchLookup(source).then((state) => {
      if (state.status === "error") loaded.delete(source)
      return state
    })
    loaded.set(source, pending)
  }
  return pending
}

/**
 * Options for the active model's `lookup` settings (decision 3.14), loaded
 * from our server once signed in, plus a status line per list for the
 * settings dialog while a list is missing.
 */
export function useLookups(
  sources: readonly string[],
  signedIn: boolean
): { lookups: SettingLookups; messages: Readonly<Record<string, string>> } {
  const [states, setStates] = useState<Record<string, LookupState>>({})
  const key = [...new Set(sources)].sort().join("|")

  useEffect(() => {
    if (!signedIn || !key) return
    let alive = true
    for (const source of key.split("|"))
      void load(source).then((state) => {
        if (alive) setStates((current) => ({ ...current, [source]: state }))
      })
    return () => {
      alive = false
    }
  }, [key, signedIn])

  return useMemo(() => {
    const lookups: Record<string, readonly LookupOption[]> = {}
    const messages: Record<string, string> = {}
    for (const source of key ? key.split("|") : []) {
      const state = states[source]
      if (!signedIn) messages[source] = "Sign in to see the options."
      else if (!state || state.status === "loading")
        messages[source] = "Loading options…"
      else if (state.status === "error") messages[source] = state.message
      else if (!state.options.length)
        messages[source] = "No options are available right now."
      else lookups[source] = state.options
    }
    return { lookups, messages }
  }, [key, signedIn, states])
}
