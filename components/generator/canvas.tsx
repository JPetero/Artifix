"use client"

import type { ReactNode } from "react"
import { BookOpen, FolderClock, LogIn } from "lucide-react"

import type { CardAction } from "@/components/studio/generation-card"
import type { GalleryItem } from "@/components/studio/gallery/gallery-types"
import { ScreenEmptyState } from "@/components/studio/screen-empty-state"
import {
  UserGenerations,
  type TileDetail,
} from "@/components/studio/user-generations"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { GeneratorTab, Surface } from "@/generation/catalog"

import { useUnpricedModelIds } from "@/lib/billing/use-pricing"
import { cn } from "@/lib/utils"

import { howItWorksSteps } from "./how-it-works"

export type CanvasView = "history" | "how"

/**
 * The right canvas (brief §9): History / How it works toggles, then either
 * the explainer (also the empty state: signed out or no history for this
 * surface) or the user's feed for this surface, newest first, with the
 * generator's hover rail and lightbox.
 */
export function GeneratorCanvas({
  surface,
  tab,
  view,
  onViewChange,
  signedIn,
  loaded,
  items,
  hasMore,
  loadingMore,
  onLoadMore,
  onSignIn,
  tileActions,
  tileDetail,
  generatingLabel,
}: {
  surface: Surface
  tab: GeneratorTab
  view: CanvasView
  onViewChange: (view: CanvasView) => void
  signedIn: boolean
  loaded: boolean
  items: GalleryItem[]
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void | Promise<unknown>
  onSignIn: () => void
  tileActions: (item: GalleryItem) => CardAction[]
  tileDetail: (item: GalleryItem) => TileDetail
  generatingLabel: (item: GalleryItem) => ReactNode
}) {
  const toggles = (
    <Tabs
      variant="segmented"
      value={view}
      onValueChange={(next) => onViewChange(next === "how" ? "how" : "history")}
    >
      <TabsList aria-label="Canvas view">
        <TabsTrigger value="history" start={<FolderClock />}>
          History
        </TabsTrigger>
        <TabsTrigger value="how" start={<BookOpen />}>
          How it works
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
  const unpriced = useUnpricedModelIds()
  const explainer = howItWorksSteps(surface, tab, unpriced)
  const showFeed = view === "history" && signedIn && items.length > 0
  const loading = view === "history" && signedIn && !loaded

  return (
    <section
      aria-label={`${surface === "image" ? "Image" : "Video"} history`}
      className={cn(
        "relative flex min-h-[70dvh] min-w-0 flex-1 flex-col rounded-[20px] border border-white/10 bg-(--panel-bg) px-3 pt-2 pb-3 md:min-h-0 md:px-4",
        // The feed scrolls inside a fixed box on phones (it is virtualized).
        showFeed && "h-[78dvh] md:h-auto"
      )}
    >
      {showFeed ? (
        <UserGenerations
          items={items}
          title={toggles}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={onLoadMore}
          tileActions={tileActions}
          tileDetail={tileDetail}
          generatingLabel={generatingLabel}
          emptyState={{
            title: "Nothing here yet",
            description: "Your generations appear here.",
          }}
        />
      ) : (
        <div className="flex flex-1 flex-col gap-3 md:min-h-0">
          <header className="flex shrink-0 items-center justify-between gap-4 px-0.5">
            {toggles}
          </header>
          {loading ? (
            <div
              className="grid flex-1 grid-cols-2 content-start gap-1.5 md:grid-cols-3"
              role="status"
              aria-label="Loading your history"
            >
              {Array.from({ length: 6 }, (_, index) => (
                <span
                  key={index}
                  className="h-40 animate-pulse rounded-xl bg-white/5 motion-reduce:animate-none md:h-56"
                />
              ))}
            </div>
          ) : explainer ? (
            <ScreenEmptyState
              className="rounded-xl"
              title={explainer.title}
              description={explainer.description}
              steps={explainer.steps}
              action={
                view === "history" && !signedIn ? (
                  <Button variant="outline" onClick={onSignIn}>
                    <LogIn /> Sign in to see your history
                  </Button>
                ) : undefined
              }
            />
          ) : null}
        </div>
      )}
    </section>
  )
}
