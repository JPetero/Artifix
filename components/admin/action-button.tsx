"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import type { ActionResult } from "@/lib/studio/action-result"

import { PILL, PRIMARY } from "./admin-ui"

/**
 * A button that runs one bound admin server action, then refreshes the
 * page's server data (or goes to `redirectTo`). `confirm` turns it into a
 * two-step button (the first click asks, the second runs). Errors show
 * next to the button.
 */
export function ActionButton({
  action,
  children,
  pendingLabel,
  confirm,
  primary = false,
  redirectTo,
}: {
  action: () => Promise<ActionResult<unknown>>
  children: React.ReactNode
  pendingLabel?: string
  confirm?: string
  primary?: boolean
  redirectTo?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = () =>
    start(async () => {
      setError(null)
      const result = await action()
      setAsking(false)
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (redirectTo) router.replace(redirectTo)
      else router.refresh()
    })

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {asking ? (
        <>
          <span className="text-xs leading-4 text-muted-foreground">
            {confirm}
          </span>
          <button
            type="button"
            className={PRIMARY}
            disabled={pending}
            onClick={run}
          >
            {pending ? (pendingLabel ?? "Working…") : "Confirm"}
          </button>
          <button
            type="button"
            className={PILL}
            disabled={pending}
            onClick={() => setAsking(false)}
          >
            Cancel
          </button>
        </>
      ) : (
        <button
          type="button"
          className={primary ? PRIMARY : PILL}
          disabled={pending}
          onClick={() => (confirm ? setAsking(true) : run())}
        >
          {pending ? (pendingLabel ?? "Working…") : children}
        </button>
      )}
      {error ? (
        <span role="alert" className="text-xs leading-4 text-[#ff8a8a]">
          {error}
        </span>
      ) : null}
    </span>
  )
}
