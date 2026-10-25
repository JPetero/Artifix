import "server-only"

import { ADMIN_NOT_FOUND, getAdmin } from "@/lib/admin/guard"
import type { CurrentUser } from "@/lib/auth/current-user"

import {
  CLIPPER_PRODUCTION_MESSAGE,
  clipperAvailability,
  type ClipperAvailability,
  type ClipperConfig,
} from "./config"
import { createClipperStore, type ClipperStore } from "./jobs"
import { createClipperWorker, type ClipperWorker } from "./worker"

/**
 * The clipper access check (decision 13.42), as for Local GPU mode (13.41):
 * role admin through getAdmin() (a session still waiting for its
 * authenticator code is signed out, 13.37, so admin + verified 2FA) and
 * never a production build. Everyone else gets "not found".
 */

export type ClipperAccess =
  | { ok: true; admin: CurrentUser; config: ClipperConfig }
  | { ok: false; status: 404 | 503; message: string }

export function decideClipperAccess(
  user: CurrentUser | null,
  availability: ClipperAvailability
): ClipperAccess {
  if (!user || user.role !== "admin")
    return { ok: false, status: 404, message: ADMIN_NOT_FOUND }
  if (!availability.ok)
    return { ok: false, status: 503, message: CLIPPER_PRODUCTION_MESSAGE }
  return { ok: true, admin: user, config: availability.config }
}

export async function clipperAccess(): Promise<ClipperAccess> {
  return decideClipperAccess(await getAdmin(), clipperAvailability())
}

type Runtime = { key: string; store: ClipperStore; worker: ClipperWorker }

const state = globalThis as typeof globalThis & {
  __artifixClipper?: Runtime
}

export function clipperRuntime(config: ClipperConfig): Runtime {
  const key = JSON.stringify(config)
  if (state.__artifixClipper?.key === key) return state.__artifixClipper
  const store = createClipperStore(config.dataDir)
  state.__artifixClipper = {
    key,
    store,
    worker: createClipperWorker(store, config),
  }
  return state.__artifixClipper
}
