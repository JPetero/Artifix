import { registerHooks } from "node:module"

/**
 * `pnpm e2e:stack`: starts the local E2E stack (e2e/global-setup.ts) and keeps
 * it running until Ctrl+C, so repeated `E2E_REUSE=1 pnpm e2e` runs skip the
 * startup. Each run still rebuilds the database. Plain Node with type
 * stripping: extensionless imports are mapped to .ts files on disk.
 */
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      const local = specifier.startsWith(".") || specifier.startsWith("file:")
      if (
        local &&
        (error as NodeJS.ErrnoException).code === "ERR_MODULE_NOT_FOUND"
      )
        return nextResolve(`${specifier}.ts`, context)
      throw error
    }
  },
})

process.env.E2E_REUSE = "1"
const { default: globalSetup } = await import("../global-setup")
const { killTree, readState, writeState } = await import("./processes")
await globalSetup()
console.info("[e2e] stack ready; run `E2E_REUSE=1 pnpm e2e`. Ctrl+C stops it.")

const stop = () => {
  for (const pid of readState()?.pids ?? []) killTree(pid)
  writeState({ pids: [], reused: false })
  process.exit(0)
}
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
setInterval(() => undefined, 60_000)
