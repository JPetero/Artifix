import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { EmptyState, FOCUS, Panel } from "@/components/admin/admin-ui"
import { CastTabs } from "@/components/cast/cast-tabs"
import { CreateFilmForm } from "@/components/films/create-film-form"
import { filmSeconds, MAX_FILMS_PER_USER } from "@/lib/films/model"
import { listOwnedFilms } from "@/lib/films/read"
import { getViewer, settleWithin } from "@/lib/site/server"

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
          <ul className="flex flex-col gap-2">
            {films.map((film) => (
              <li key={film.id}>
                <Link
                  href={`/films/${film.id}`}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.03] p-3 hover:bg-white/[0.06] ${FOCUS}`}
                >
                  <span className="font-semibold">{film.title}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {film.aspect} · {film.clips.length}{" "}
                    {film.clips.length === 1 ? "clip" : "clips"} ·{" "}
                    {filmSeconds(film, true)} s finished
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}
