import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { connect } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

/** Process helpers for the E2E stack: spawn with a log file, wait for ports, kill trees. */

export const ROOT = fileURLToPath(new URL("../../", import.meta.url))
// Logs and the stack state live outside Playwright's outputDir, which it empties.
export const RESULTS = path.join(ROOT, ".data", "e2e")
const STATE_FILE = path.join(RESULTS, "e2e-stack.json")

export type StackState = { pids: number[]; reused: boolean }

export function readState(): StackState | null {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8")) as StackState
  } catch {
    return null
  }
}

export function writeState(state: StackState): void {
  mkdirSync(RESULTS, { recursive: true })
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
}

/** Starts `node <args>` in the project root, its output appended to .data/e2e/<log>. */
export function startNode(
  args: string[],
  env: Record<string, string>,
  log: string
): ChildProcess {
  mkdirSync(RESULTS, { recursive: true })
  const fd = openSync(path.join(RESULTS, log), "a")
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", fd, fd],
    windowsHide: true,
  })
  closeSync(fd)
  child.unref()
  return child
}

/** Runs `node <args>` to completion; throws with the output tail on failure. */
export function runNode(args: string[], env: Record<string, string>): void {
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    windowsHide: true,
  })
  if (result.status !== 0)
    throw new Error(
      `node ${args.join(" ")} failed:\n${`${result.stdout}\n${result.stderr}`.slice(-2000)}`
    )
}

export function portOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host })
    socket.setTimeout(1000)
    socket.once("connect", () => {
      socket.destroy()
      resolve(true)
    })
    socket.once("timeout", () => {
      socket.destroy()
      resolve(false)
    })
    socket.once("error", () => resolve(false))
  })
}

export async function waitFor(
  what: string,
  check: () => Promise<boolean>,
  timeoutMs: number
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await check()) return
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

/** Kills a process and its children (next dev spawns workers). */
export function killTree(pid: number): void {
  if (process.platform === "win32")
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    })
  else {
    try {
      process.kill(-pid, "SIGTERM")
    } catch {
      try {
        process.kill(pid, "SIGTERM")
      } catch {
        // Already gone.
      }
    }
  }
}
