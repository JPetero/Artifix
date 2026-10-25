import type { Metadata } from "next"

import { Panel } from "@/components/admin/admin-ui"
import { MovieStudio } from "@/components/admin/movie-studio"
import { requireAdminPage } from "@/lib/admin/page-guard"
import {
  LOCAL_MOVIE_DISCLAIMER,
  LOCAL_SFW_NOTICE,
  MOVIE_DISCLAIMER,
  MOVIE_PRODUCTION_MESSAGE,
  movieAvailability,
  SFW_NOTICE,
} from "@/lib/movies/config"

export const metadata: Metadata = { title: "Movies · Admin" }

/**
 * /admin/movies (decision 13.43): the lean admin movie creator. Admin
 * (two-factor verified) only and off in production builds. Plans scenes,
 * shoots them through the normal generation pipeline (waived for admins),
 * and assembles the movie with ffmpeg on this machine.
 */
export default async function MoviesPage() {
  await requireAdminPage()
  const availability = movieAvailability()
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Movie creator</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {availability.ok && availability.config.localOnly
            ? `An idea into a planned, shot and assembled movie, all on this PC: a scene plan you can edit, shots rendered on your GPU, narration from Piper voices and your own music, mixed with ffmpeg. ${LOCAL_SFW_NOTICE}`
            : `An idea into a planned, shot and assembled movie: a scene plan you can edit, one generation per shot, then narration, music and captions mixed locally with ffmpeg. ${SFW_NOTICE}`}
        </p>
      </div>
      {availability.ok ? (
        <MovieStudio
          disclaimer={
            availability.config.localOnly
              ? LOCAL_MOVIE_DISCLAIMER
              : MOVIE_DISCLAIMER
          }
        />
      ) : (
        <Panel title="Not available">
          <p className="text-sm">{MOVIE_PRODUCTION_MESSAGE}</p>
        </Panel>
      )}
    </div>
  )
}
