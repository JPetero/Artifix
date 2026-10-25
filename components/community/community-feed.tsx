"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { loadCommunityPage } from "@/lib/community/actions"
import type {
  CommunityItem,
  CommunityKind,
  CommunityPage,
} from "@/lib/community/types"

import { JustifiedRows } from "./community-tile"

/**
 * The public feed's pages (decision 6.14: page size 24, cursor pagination).
 * The first page is server-rendered; later pages load as the end comes
 * within reach (IntersectionObserver), and the "Load more" button does the
 * same for keyboards and when the observer is unavailable. Loaded tiles are
 * never removed. A remount (new `kind`) starts over from the server page.
 */
export function CommunityFeed({
  initial,
  kind,
}: {
  initial: CommunityPage
  kind: CommunityKind
}) {
  const [items, setItems] = useState<CommunityItem[]>(initial.items)
  const [cursor, setCursor] = useState<string | null>(initial.nextCursor)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const sentinel = useRef<HTMLDivElement>(null)

  const loadMore = useCallback(async () => {
    if (!cursor || busy.current) return
    busy.current = true
    setLoading(true)
    setError(null)
    try {
      const result = await loadCommunityPage({ cursor, kind })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setItems((current) => {
        const ids = new Set(current.map((item) => item.id))
        return [
          ...current,
          ...result.data.items.filter((item) => !ids.has(item.id)),
        ]
      })
      setCursor(result.data.nextCursor)
    } catch {
      setError("The feed could not load. Try again.")
    } finally {
      busy.current = false
      setLoading(false)
    }
  }, [cursor, kind])

  useEffect(() => {
    const node = sentinel.current
    if (
      !node ||
      !cursor ||
      error ||
      typeof IntersectionObserver === "undefined"
    )
      return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void loadMore()
      },
      { rootMargin: "1200px 0px" }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [cursor, error, loadMore])

  return (
    <div className="flex flex-col gap-6">
      <JustifiedRows items={items} label="Published generations" />
      <div
        ref={sentinel}
        className="flex min-h-12 flex-col items-center justify-center gap-2"
      >
        {error ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {error}
          </p>
        ) : null}
        {cursor ? (
          <Button
            variant="outline"
            size="lg"
            disabled={loading}
            onClick={() => void loadMore()}
          >
            {loading ? <Loader2 className="animate-spin" /> : null}
            {loading ? "Loading" : error ? "Try again" : "Load more"}
          </Button>
        ) : items.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            You&apos;re all caught up.
          </p>
        ) : null}
      </div>
    </div>
  )
}
