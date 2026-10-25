import type { Metadata } from "next"
import Link from "next/link"
import { ArrowDownWideNarrow } from "lucide-react"

import { CommunityFeed } from "@/components/community/community-feed"
import { COVER_IMAGES } from "@/components/effects/cover-images"
import { ScreenEmptyState } from "@/components/studio/screen-empty-state"
import { listCommunityFeed } from "@/lib/community/read"
import type { CommunityKind, CommunityPage } from "@/lib/community/types"
import { firstParam, type SearchParams } from "@/lib/site/params"
import { getViewer, settleWithin } from "@/lib/site/server"
import { cn } from "@/lib/utils"

export const metadata: Metadata = {
  title: "Community",
  description:
    "Images and videos people made and chose to publish. Open one to see its prompt and recreate it.",
}

const FILTERS: { kind: CommunityKind; label: string; param?: string }[] = [
  { kind: "all", label: "All" },
  { kind: "image", label: "Images", param: "images" },
  { kind: "video", label: "Videos", param: "videos" },
]

const EMPTY_PAGE: CommunityPage = { items: [], nextCursor: null }

/**
 * Community feed (brief §9, ui-inventory §4.6.2, decision 6.14): published
 * generations only, newest first, 24 per page with a cursor. Signed-out
 * visitors browse it. `?type=images|videos` filters by kind.
 */
export default async function CommunityPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const type = firstParam((await searchParams).type)
  const filter = FILTERS.find((item) => item.param === type) ?? FILTERS[0]!
  const [page, viewer] = await Promise.all([
    settleWithin(
      listCommunityFeed({ kind: filter.kind }),
      4_000,
      EMPTY_PAGE,
      "community feed read"
    ),
    getViewer(),
  ])

  return (
    <div className="flex w-full flex-col gap-6 px-4 pt-6 pb-10 md:gap-8 md:px-8 md:pt-10">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-[32px] leading-9 font-bold tracking-[-0.04em] uppercase md:text-[56px] md:leading-[60px]">
          Community
        </h1>
        <p className="max-w-[620px] text-sm leading-5 text-muted-foreground md:text-base md:leading-6">
          Images and videos people made here and chose to publish. Open one to
          see its prompt, model and settings, then recreate it with your own
          twist.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by type">
          <ul className="flex items-center gap-1 rounded-xl bg-white/[0.04] p-1">
            {FILTERS.map((item) => {
              const active = item.kind === filter.kind
              return (
                <li key={item.kind}>
                  <Link
                    href={
                      item.param
                        ? `/community?type=${item.param}`
                        : "/community"
                    }
                    scroll={false}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-8 items-center rounded-lg px-3.5 text-sm leading-5 font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-white text-[#0b0b0b]"
                        : "text-muted-foreground hover:bg-white/8 hover:text-foreground"
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <ArrowDownWideNarrow aria-hidden className="size-3.5" />
          Newest first
        </p>
      </div>

      {page.items.length === 0 ? (
        <ScreenEmptyState
          className="min-h-[420px] rounded-2xl border border-white/5"
          images={COVER_IMAGES}
          title={
            filter.kind === "all"
              ? "Nothing published yet"
              : `No ${filter.label.toLowerCase()} published yet`
          }
          description={
            viewer
              ? "Publish one of your generations from Assets and it shows up here."
              : "Generations appear here once their creators publish them."
          }
          action={
            <Link
              href={viewer ? "/assets" : "/image"}
              className="inline-flex h-9 items-center rounded-[10px] bg-white/10 px-4 text-sm font-semibold text-foreground transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {viewer ? "Open Assets" : "Start creating"}
            </Link>
          }
        />
      ) : (
        <CommunityFeed key={filter.kind} initial={page} kind={filter.kind} />
      )}
    </div>
  )
}
