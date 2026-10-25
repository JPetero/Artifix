"use client"

import { useEffect } from "react"
import { Sparkles } from "lucide-react"

/**
 * A short status pill shown when an action resumes after sign-in, e.g.
 * "Continuing your generation…". It hides itself after a few seconds.
 */
export function AuthResumeNotice({
  message,
  onDone,
  durationMs = 4000,
}: {
  message: string | null
  onDone: () => void
  durationMs?: number
}) {
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(onDone, durationMs)
    return () => window.clearTimeout(timer)
  }, [durationMs, message, onDone])

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center px-4"
    >
      {message ? (
        <span className="inline-flex animate-in items-center gap-2 rounded-full border border-white/10 bg-q-background-glass px-4 py-2 text-q-body-sm-medium shadow-lg backdrop-blur fade-in-0 slide-in-from-top-2 motion-reduce:animate-none">
          <Sparkles className="size-4 text-primary" />
          {message}
        </span>
      ) : null}
    </div>
  )
}
