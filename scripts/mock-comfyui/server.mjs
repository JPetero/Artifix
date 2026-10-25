#!/usr/bin/env node
/**
 * Mock ComfyUI for Local GPU mode without a GPU. Dev/test tooling only:
 * binds loopback and refuses NODE_ENV=production.
 *
 *   pnpm comfy:mock [--port 8189] [--token secret]
 *
 * Then in .env.local: LOCAL_GPU_URL=http://127.0.0.1:8189 (LOCAL_GPU_TOKEN=secret).
 * Put "[mock:error]" in a prompt to get an execution error.
 */
import { parseArgs } from "node:util"

import { createMockComfy, DEFAULT_PORT } from "./mock.mjs"

if (process.env.NODE_ENV === "production") {
  console.error("[mock-comfyui] refusing to start with NODE_ENV=production")
  process.exit(1)
}

const { values } = parseArgs({ options: { port: { type: "string" }, token: { type: "string" } } })
const mock = createMockComfy({ port: Number(values.port ?? DEFAULT_PORT), token: values.token })
await mock.listen()
console.log(`[mock-comfyui] listening on ${mock.url}`)
