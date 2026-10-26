import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

/**
 * Owner lock (decision 13.66). The owner package's installer writes
 * `<dataDir>/owner.lock`: the owner's email and a hash of this PC's machine
 * id. While it exists, Local GPU mode answers only that account, on that
 * PC; anyone else gets "not found", another PC gets a refusal. No lock file
 * means a developer checkout: the admin + 2FA rule alone applies (13.41).
 * The same hash is computed by scripts/owner-install.mjs.
 */

export type OwnerLock = {
  version: 1
  ownerEmail: string
  machine: string
  createdAt: string
}

export type OwnerLockState =
  { kind: "none" } | { kind: "corrupt" } | { kind: "locked"; lock: OwnerLock }

export const LOCK_FILE = "owner.lock"

export function hashMachine(raw: string): string {
  return createHash("sha256")
    .update(`artifix-owner-lock:${raw.trim().toLowerCase()}`)
    .digest("hex")
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: 4000, windowsHide: true }, (error, out) =>
      resolve(error ? "" : String(out))
    )
  })
}

/** The OS machine id (Windows MachineGuid, /etc/machine-id, macOS UUID). */
export async function rawMachineId(
  platform: NodeJS.Platform = process.platform
): Promise<string | null> {
  if (platform === "win32") {
    const out = await run("reg", [
      "query",
      "HKLM\\SOFTWARE\\Microsoft\\Cryptography",
      "/v",
      "MachineGuid",
    ])
    return /MachineGuid\s+REG_SZ\s+([\w-]+)/i.exec(out)?.[1] ?? null
  }
  if (platform === "darwin") {
    const out = await run("ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"])
    return /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(out)?.[1] ?? null
  }
  // Two fixed paths (static for the bundler's file tracing).
  const id =
    (await readFile("/etc/machine-id", "utf8").catch(() => "")).trim() ||
    (await readFile("/var/lib/dbus/machine-id", "utf8").catch(() => "")).trim()
  return id || null
}

let cached: Promise<string | null> | undefined

export function machineHash(): Promise<string | null> {
  cached ??= rawMachineId().then((id) => (id ? hashMachine(id) : null))
  return cached
}

export async function readOwnerLock(dataDir: string): Promise<OwnerLockState> {
  let text: string
  try {
    text = await readFile(join(dataDir, LOCK_FILE), "utf8")
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "none" }
      : { kind: "corrupt" }
  }
  try {
    const lock = JSON.parse(text) as Partial<OwnerLock>
    if (
      lock.version === 1 &&
      typeof lock.ownerEmail === "string" &&
      typeof lock.machine === "string" &&
      /^[a-f0-9]{64}$/.test(lock.machine)
    )
      return { kind: "locked", lock: lock as OwnerLock }
  } catch {
    // fall through: fail closed
  }
  return { kind: "corrupt" }
}

export type LockDecision =
  { ok: true } | { ok: false; status: 404 | 503; message: string }

export const LOCK_MESSAGES = {
  corrupt:
    "The owner lock (.data/local-gpu/owner.lock) is unreadable, so Local GPU mode stays closed. Reinstall from your owner package.",
  machine:
    "This Artifix install is locked to the PC it was installed on. Install your owner package on this PC to use it here.",
} as const

/** Pure decision, for tests: the signed-in admin's email and this PC. */
export function checkOwnerLock(
  state: OwnerLockState,
  email: string,
  machine: string | null,
  notFound: string
): LockDecision {
  if (state.kind === "none") return { ok: true }
  if (state.kind === "corrupt")
    return { ok: false, status: 503, message: LOCK_MESSAGES.corrupt }
  if (email.trim().toLowerCase() !== state.lock.ownerEmail.trim().toLowerCase())
    return { ok: false, status: 404, message: notFound }
  if (!machine || machine !== state.lock.machine)
    return { ok: false, status: 503, message: LOCK_MESSAGES.machine }
  return { ok: true }
}
