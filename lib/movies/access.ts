import "server-only"

import { ADMIN_NOT_FOUND, getAdmin } from "@/lib/admin/guard"
import type { CurrentUser } from "@/lib/auth/current-user"

import {
  MOVIE_PRODUCTION_MESSAGE,
  movieAvailability,
  type MovieAvailability,
  type MovieConfig,
} from "./config"

/**
 * The movie creator's access check (decision 13.43), as for the clipper
 * (13.42): role admin through getAdmin() (admin + verified 2FA, 13.37) and
 * never a production build. Everyone else gets "not found".
 */

export type MovieAccess =
  | { ok: true; admin: CurrentUser; config: MovieConfig }
  | { ok: false; status: 404 | 503; message: string }

export function decideMovieAccess(
  user: CurrentUser | null,
  availability: MovieAvailability
): MovieAccess {
  if (!user || user.role !== "admin")
    return { ok: false, status: 404, message: ADMIN_NOT_FOUND }
  if (!availability.ok)
    return { ok: false, status: 503, message: MOVIE_PRODUCTION_MESSAGE }
  return { ok: true, admin: user, config: availability.config }
}

export async function movieAccess(): Promise<MovieAccess> {
  return decideMovieAccess(await getAdmin(), movieAvailability())
}
