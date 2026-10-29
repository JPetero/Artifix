import "server-only"

import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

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
import { createLoraLibrary, type LoraLibrary } from "./lora-library"
import {
  checkOwnerLock,
  machineHash,
  readOwnerLock,
  type OwnerLockState,
} from "./owner-lock"
import { createPresetStore, type PresetStore } from "./presets"
import {
  connectProgress,
  createProgressState,
  type ProgressState,
} from "./progress"
import { CLIENT_ID, createRunner, type Runner } from "./runner"
import {
  CAPTION_PROMPT,
  createTrainer,
  trainingConfig,
  type Trainer,
} from "./training"
import { describeImage } from "@/lib/local-ai/assistant"

/**
 * The Local GPU access check (decision 13.41): role admin (getAdmin; a
 * session waiting for its authenticator code reads as signed out, 13.37, so
 * this is admin + verified 2FA), LOCAL_GPU_URL set, and not a production
 * build. Everyone else gets "not found".
 */

export type LocalGpuAccess =
  | { ok: true; admin: CurrentUser; config: LocalGpuConfig }
  | { ok: false; status: 404 | 503; message: string }

/**
 * Pure decision, for tests. With an owner lock (13.66) only the owner's
 * account on the owner's PC gets through.
 */
export function decideLocalGpuAccess(
  user: CurrentUser | null,
  availability: LocalGpuAvailability,
  owner: { state: OwnerLockState; machine: string | null } = {
    state: { kind: "none" },
    machine: null,
  }
): LocalGpuAccess {
  if (!user || user.role !== "admin")
    return { ok: false, status: 404, message: ADMIN_NOT_FOUND }
  if (!availability.ok)
    return {
      ok: false,
      status: 503,
      message: UNAVAILABLE_MESSAGES[availability.reason],
    }
  const lock = checkOwnerLock(
    owner.state,
    user.email,
    owner.machine,
    ADMIN_NOT_FOUND
  )
  if (!lock.ok) return lock
  return { ok: true, admin: user, config: availability.config }
}

export async function localGpuAccess(): Promise<LocalGpuAccess> {
  const availability = localGpuAvailability()
  const user = await getAdmin()
  if (!user || !availability.ok) return decideLocalGpuAccess(user, availability)
  const state = await readOwnerLock(availability.config.dataDir)
  const machine = state.kind === "locked" ? await machineHash() : null
  return decideLocalGpuAccess(user, availability, { state, machine })
}

type Runtime = {
  key: string
  config: LocalGpuConfig
  characters: CharacterStore
  presets: PresetStore
  loras: LoraLibrary
  client: ComfyClient
  store: JobStore
  runner: Runner
  progress: ProgressState
  /** LoRA training from photos (13.68); null without LOCAL_TRAIN_DIR. */
  trainer: Trainer | null
  trainerOff?: string
  /** The owner's pause (13.87): running work finishes, nothing new starts. */
  queue: { paused(): boolean; setPaused(paused: boolean): void }
}

/** The pause survives restarts in `<dataDir>/queue.json`. */
function createQueueState(dataDir: string): Runtime["queue"] {
  const file = join(dataDir, "queue.json")
  let paused = false
  try {
    paused = JSON.parse(readFileSync(file, "utf8")).paused === true
  } catch {}
  return {
    paused: () => paused,
    setPaused(next) {
      paused = next
      mkdirSync(dataDir, { recursive: true })
      writeFileSync(file, JSON.stringify({ paused }))
    },
  }
}

const state = globalThis as typeof globalThis & {
  __artifixLocalGpu?: Runtime
  __artifixLocalGpuWorker?: ReturnType<typeof setInterval>
  __artifixLocalGpuTicking?: boolean
  __artifixLocalGpuSocket?: { close(): void }
}

export function localGpuRuntime(config: LocalGpuConfig): Runtime {
  const key = JSON.stringify(config)
  if (state.__artifixLocalGpu?.key === key) return state.__artifixLocalGpu
  const client = createComfyClient({ url: config.url, token: config.token })
  const store = createJobStore(config.dataDir)
  const progress = createProgressState()
  const training = trainingConfig()
  const trainer = training.ok
    ? createTrainer({
        dataDir: config.dataDir,
        config: training.config,
        describe: (image) => describeImage(image, CAPTION_PROMPT),
      })
    : null
  const queue = createQueueState(config.dataDir)
  const runner = createRunner({
    store,
    client,
    ffmpeg: () => detectFfmpeg(),
    progress,
    maxInFlight: config.maxInFlight,
    // Training needs the whole GPU: the queue waits while it runs.
    paused: () => queue.paused() || (trainer?.running() ?? false),
  })
  state.__artifixLocalGpuSocket?.close()
  state.__artifixLocalGpuSocket = undefined
  state.__artifixLocalGpu = {
    key,
    config,
    client,
    store,
    runner,
    progress,
    characters: createCharacterStore(config.dataDir),
    presets: createPresetStore(config.dataDir),
    loras: createLoraLibrary(config.dataDir),
    trainer,
    trainerOff: training.ok ? undefined : training.reason,
    queue,
  }
  return state.__artifixLocalGpu
}

/**
 * Runs the queue in-process every 4 s while jobs are active (overnight
 * too), with ComfyUI's progress socket open for the same time.
 */
export function ensureLocalGpuWorker(runtime: Runtime) {
  if (state.__artifixLocalGpuWorker) return
  state.__artifixLocalGpuSocket ??= connectProgress({
    url: runtime.config.url,
    token: runtime.config.token,
    clientId: CLIENT_ID,
    state: runtime.progress,
  })
  const timer = setInterval(async () => {
    if (state.__artifixLocalGpuTicking) return
    state.__artifixLocalGpuTicking = true
    try {
      const active = await runtime.runner.tick()
      if (active === 0) {
        clearInterval(timer)
        state.__artifixLocalGpuWorker = undefined
        state.__artifixLocalGpuSocket?.close()
        state.__artifixLocalGpuSocket = undefined
      }
    } catch (error) {
      console.warn("[local-gpu] tick failed", (error as Error).message)
    } finally {
      state.__artifixLocalGpuTicking = false
    }
  }, 4000)
  state.__artifixLocalGpuWorker = timer
}
