import { isRemote } from "./stack/config"
import { killTree, readState, writeState } from "./stack/processes"

/** Stops what global-setup started, unless E2E_REUSE=1 keeps it for the next run. */
export default async function globalTeardown(): Promise<void> {
  if (isRemote()) return
  const state = readState()
  if (!state) return
  if (process.env.E2E_REUSE === "1") return
  for (const pid of state.pids) killTree(pid)
  writeState({ pids: [], reused: false })
}
