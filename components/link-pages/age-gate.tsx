"use client"

import { useState, useSyncExternalStore } from "react"

import { cn } from "@/lib/utils"

/**
 * The 18+ gate in front of an adult link page (decision 13.64). Nothing of
 * the page shows until the visitor says they are 18 or older; the answer
 * is remembered for this slug in sessionStorage (this tab, this visit).
 * The server render always shows the question: storage is read only in
 * the browser, through useSyncExternalStore, and every access is guarded
 * (private windows and blocked storage throw).
 */

const CHANGE_EVENT = "artifix:link-page-age"

function storageKey(slug: string): string {
  return `artifix:link-page-age:${slug}`
}

function readConfirmed(slug: string): boolean {
  try {
    return window.sessionStorage.getItem(storageKey(slug)) === "yes"
  } catch {
    return false
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener("storage", onChange)
  }
}

const BUTTON =
  "inline-flex h-12 w-full items-center justify-center rounded-2xl px-5 text-base leading-6 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0c0f]"

export function AgeGate({
  slug,
  children,
}: {
  slug: string
  children: React.ReactNode
}) {
  const stored = useSyncExternalStore(
    subscribe,
    () => readConfirmed(slug),
    () => false
  )
  // Set when storage is unavailable, so "yes" still opens the page.
  const [accepted, setAccepted] = useState(false)
  const [left, setLeft] = useState(false)

  if (stored || accepted) return <>{children}</>

  const confirm = () => {
    try {
      window.sessionStorage.setItem(storageKey(slug), "yes")
    } catch {
      // Storage blocked: the answer lasts until the page reloads.
    }
    setAccepted(true)
    window.dispatchEvent(new Event(CHANGE_EVENT))
  }

  const leave = () => {
    setLeft(true)
    if (window.history.length > 1) window.history.back()
  }

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <section
        aria-labelledby="age-gate-title"
        className="flex w-full max-w-[400px] flex-col items-center gap-5 rounded-3xl border border-white/10 bg-white/[0.04] p-6 text-center backdrop-blur-sm"
      >
        <span
          aria-hidden
          className="flex size-14 items-center justify-center rounded-full border-2 border-white/70 text-lg font-bold"
        >
          18+
        </span>
        {left ? (
          <>
            <h1
              id="age-gate-title"
              className="text-xl leading-7 font-bold tracking-[-0.01em]"
            >
              This page is for adults only
            </h1>
            <p className="text-[15px] leading-6 text-white/70">
              You can close this tab.
            </p>
          </>
        ) : (
          <>
            <h1
              id="age-gate-title"
              className="text-xl leading-7 font-bold tracking-[-0.01em]"
            >
              This page links to content for adults (18+). Are you 18 or older?
            </h1>
            <div className="flex w-full flex-col gap-3">
              <button
                type="button"
                onClick={confirm}
                className={cn(
                  BUTTON,
                  "bg-white text-[#0b0c0f] hover:bg-white/90"
                )}
              >
                I&apos;m 18 or older
              </button>
              <button
                type="button"
                onClick={leave}
                className={cn(
                  BUTTON,
                  "border border-white/20 bg-transparent text-white hover:bg-white/10"
                )}
              >
                Leave
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
