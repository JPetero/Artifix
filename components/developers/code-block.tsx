"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"

import { cn } from "@/lib/utils"

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)"

/** A copy-paste snippet with a Copy button (the /developers setup guide). */
export function CodeBlock({
  code,
  label,
  className,
}: {
  code: string
  /** What the snippet is, for the button's accessible name. */
  label: string
  className?: string
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setState("copied")
    } catch {
      setState("failed")
    }
  }
  return (
    <div
      className={cn(
        "relative min-w-0 rounded-xl border border-white/[0.08] bg-black/40",
        className
      )}
    >
      <pre className="overflow-x-auto p-3 pr-24 font-mono text-[13px] leading-5 whitespace-pre">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label}`}
        className={cn(
          "absolute top-2 right-2 inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.06] px-2 text-xs font-semibold hover:bg-white/10",
          FOCUS
        )}
      >
        {state === "copied" ? (
          <Check aria-hidden className="size-3.5" />
        ) : (
          <Copy aria-hidden className="size-3.5" />
        )}
        {state === "copied" ? "Copied" : state === "failed" ? "Select" : "Copy"}
      </button>
    </div>
  )
}
