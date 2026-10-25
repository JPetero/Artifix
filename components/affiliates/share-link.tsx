"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"

import { PILL } from "@/components/admin/admin-ui"

/** A share link with a copy button. */
export function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <code className="min-w-0 truncate rounded-lg bg-white/[0.05] px-2 py-1 text-[13px] leading-5">
        {url}
      </code>
      <button
        type="button"
        className={PILL}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          } catch {
            setCopied(false)
          }
        }}
      >
        {copied ? (
          <Check aria-hidden className="size-4" />
        ) : (
          <Copy aria-hidden className="size-4" />
        )}
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  )
}
