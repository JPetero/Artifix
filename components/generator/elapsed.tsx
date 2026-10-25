"use client"

import { useEffect, useState } from "react"

import { formatElapsed } from "./logic"

/** A generating tile's label with a ticking timer (text only, so reduced motion is unaffected). */
export function GeneratingLabel({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <>
      Generating
      <span className="ml-1.5 tabular-nums opacity-80">
        {formatElapsed(now - since)}
      </span>
    </>
  )
}
