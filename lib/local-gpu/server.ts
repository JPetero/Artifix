import "server-only"

import { getAdmin, ADMIN_NOT_FOUND } from "@/lib/admin/guard"
import type { CurrentUser } from "@/lib/auth/current-user"

import { createCharacterStore, type CharacterStore } from "./characters"
import { createComfyClient, type ComfyClient } from "./comfy-client"
import {
  localGpuAvailability,
  UNAVAILABLE_MESSAGES,
  type LocalGpuAvailability,
  type LocalGpuConfig,
} from "./config"
import { detectFfmpeg } from "./ffmpeg"
import { createJobStore, type JobStore } from "./jobs"
import { createRunner, type Runner } from "./runner"

/**
 * The Local GPU access check (decision 13.41): role admin (getAdmin; a
 * session waiting for its authenticator code reads as signed out, 13.37, so
 * this is admin + verified 2FA), LOCAL_GPU_URL set, and not a production
 * build. Everyone else gets "not found".
 */

export type LocalGpuAccess =
  | { ok: true; admin: CurrentUser; config: LocalGpuConfig }
  | { ok: false; status: 404 | 503; message: string }

/** Pure decision, for tests. */
export function decideLocalGpuAccess(
  user: CurrentUser | null,
  availability: LocalGpuAvailability
): LocalGpuAccess {
  if (!user || user.role !== "admin")
    return { ok: false, status: 404, message: ADMIN_NOT_FOUND }
  if (!availability.ok)
    return {
      ok: false,
      status: 503,
      message: UNAVAILABLE_MESSAGES[availability.reason],
    }
  return { ok: true, admin: user, config: availability.config }
}

export async function localGpuAccess(): Promise<LocalGpuAccess> {
  return decideLocalGpuAccess(await getAdmin(), localGpuAvailability())
}

type Runtime = {
  key: string
  characters: CharacterStore
  client: ComfyClient
  store: JobStore
  runner: Runner
}

const state = globalThis as typeof globalThis & {
  __artifixLocalGpu?: Runtime
  __artifixLocalGpuWorker?: ReturnType<typeof setInterval>
  __artifixLocalGpuTicking?: boolean
}

export function localGpuRuntime(config: LocalGpuConfig): Runtime {
  const key = `${config.url}|${config.token ?? ""}|${config.dataDir}`
  if (state.__artifixLocalGpu?.key === key) return state.__artifixLocalGpu
  const client = createComfyClient({ url: config.url, token: config.token })
  const store = createJobStore(config.dataDir)
  const runner = createRunner({ store, client, ffmpeg: () => detectFfmpeg() })
  const characters = createCharacterStore(config.dataDir)
  state.__artifixLocalGpu = { key, client, store, runner, characters }
  return state.__artifixLocalGpu
}

/** Runs the queue in-process every 4 s while jobs are active (overnight too). */
export function ensureLocalGpuWorker(runtime: Runtime) {
  if (state.__artifixLocalGpuWorker) return
  const timer = setInterval(async () => {
    if (state.__artifixLocalGpuTicking) return
    state.__artifixLocalGpuTicking = true
    try {
      const active = await runtime.runner.tick()
      if (active === 0) {
        clearInterval(timer)
        state.__artifixLocalGpuWorker = undefined
      }
    } catch (error) {
      console.warn("[local-gpu] tick failed", (error as Error).message)
    } finally {
      state.__artifixLocalGpuTicking = false
    }
  }, 4000)
  state.__artifixLocalGpuWorker = timer
}
