/* eslint-disable @next/next/no-img-element -- film frames are served from our own storage; no image proxy. */
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { EmptyState, FOCUS, Panel } from "@/components/admin/admin-ui"
import { CastTabs } from "@/components/cast/cast-tabs"
import { CreateFilmForm } from "@/components/films/create-film-form"
import { filmSummary, MAX_FILMS_PER_USER } from "@/lib/films/model"
import { listOwnedFilms } from "@/lib/films/read"
import { getViewer, settleWithin } from "@/lib/site/server"

const PLATFORM_NAMES: Record<string, string> = {
  tiktok: "TikTok",
  reels: "Reels",
  shorts: "Shorts",
}

// The server cannot know the viewer's time zone, so the date only.
const EDITED = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

export const metadata: Metadata = {
  title: "Video Studio",
  description:
    "Make films from clips that keep your characters, places and products consistent.",
}

/**
 * /films (decision 13.79): the user's films and the form that starts one.
 * Signed-in only (proxy.ts redirects; this page checks the session itself).
 */
export default async function FilmsPage() {
  const viewer = await getViewer()
  if (!viewer) redirect("/login?callbackUrl=%2Ffilms")
  const films = await settleWithin(
    listOwnedFilms(viewer.id),
    5_000,
    [],
    "films read"
  )
  const full = films.length >= MAX_FILMS_PER_USER

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:py-10">
      <header className="flex flex-col gap-3">
        <CastTabs active="films" />
        <h1 className="font-heading text-[28px] leading-8 font-bold tracking-[-0.03em] uppercase md:text-[36px] md:leading-10">
          Video Studio
        </h1>
        <p className="max-w-[720px] text-sm leading-5 text-muted-foreground">
          Plan a film clip by clip. Each clip gets a frame with your Cast in it,
          picks up where the last one ended, then comes to life. Play the whole
          film as you go.
        </p>
      </header>
      <Panel title="New film">
        {full ? (
          <p className="text-sm leading-5 text-muted-foreground">
            You have {MAX_FILMS_PER_USER} films, the most one account can keep.
            Delete one to start another.
          </p>
        ) : (
          <CreateFilmForm />
        )}
      </Panel>
      <Panel title="Your films">
        {films.length === 0 ? (
          <EmptyState>
            No films yet. Give your first one a title above.
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {films.map((film) => {
              const summary = filmSummary(film)
              const done = summary.total
                ? Math.round((summary.made / summary.total) * 100)
                : 0
              return (
                <li key={film.id}>
                  <Link
                    href={`/films/${film.id}`}
                    className={`flex h-full flex-col overflow-hidden rounded-xl border border-white/8 bg-white/[0.03] hover:bg-white/[0.06] ${FOCUS}`}
                  >
                    <span
                      className="relative block w-full overflow-hidden bg-white/[0.04]"
                      style={{ aspectRatio: film.aspect.replace(":", " / ") }}
                    >
                      {summary.thumb ? (
                        <img
                          src={summary.thumb}
                          alt=""
                          loading="lazy"
                          className="absolute inset-0 size-full object-cover"
                        />
                      ) : (
                        <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">
                          No frames yet
                        </span>
                      )}
                      <span className="absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium">
                        {film.aspect}
                        {film.platform
                          ? ` · ${PLATFORM_NAMES[film.platform]}`
                          : ""}
                      </span>
                    </span>
                    <span className="flex flex-col gap-1.5 p-3">
                      <span className="truncate font-semibold">
                        {film.title}
                      </span>
                      <span className="text-[13px] text-muted-foreground">
                        {summary.total
                          ? `${summary.made} of ${summary.total} ${summary.total === 1 ? "clip" : "clips"} made · ${summary.seconds} s`
                          : "No clips yet"}
                      </span>
                      <span
                        aria-hidden
                        className="h-1 overflow-hidden rounded-full bg-white/10"
                      >
                        <span
                          className="block h-full rounded-full bg-emerald-400/80"
                          style={{ width: `${done}%` }}
                        />
                      </span>
                      <span className="text-[12px] text-muted-foreground">
                        Edited {EDITED.format(new Date(film.updatedAt))}
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
    </div>
  )
}
