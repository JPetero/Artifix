import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { FilmEditor } from "@/components/films/film-editor"
import { listOwnedCast } from "@/lib/cast/read"
import { getOwnedFilm, listOwnedFilms } from "@/lib/films/read"
import { getViewer, settleWithin } from "@/lib/site/server"

type Params = Promise<{ id: string }>

export const metadata: Metadata = { title: "Video Studio" }

/**
 * /films/[id] (decision 13.79): edit one film's clips and play it. Signed
 * out goes to /login; another user's (or an unknown) film is a 404.
 */
export default async function FilmPage({ params }: { params: Params }) {
  const [{ id }, viewer] = await Promise.all([params, getViewer()])
  if (!viewer)
    redirect(`/login?callbackUrl=${encodeURIComponent(`/films/${id}`)}`)
  const [film, cast, films] = await Promise.all([
    settleWithin(getOwnedFilm(id, viewer.id), 5_000, null, "film read"),
    settleWithin(listOwnedCast(viewer.id), 5_000, [], "cast list read"),
    settleWithin(listOwnedFilms(viewer.id), 5_000, [], "film list read"),
  ])
  if (!film) notFound()
  // Only an empty film offers templates; its own earlier films are some
  // (decision 13.109).
  const sources = film.clips.length
    ? []
    : films.filter((f) => f.id !== film.id && f.clips.length).slice(0, 20)
  return <FilmEditor key={film.id} film={film} cast={cast} sources={sources} />
}
