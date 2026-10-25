#!/usr/bin/env node
/**
 * Mock direct providers (Gemini Interactions, OpenAI Images, ElevenLabs,
 * BytePlus ModelArk Seedream) for
 * local development and end-to-end tests. Dev/test tooling only: it binds
 * loopback only and refuses NODE_ENV=production.
 *
 *   pnpm providers:mock [--port 4020] [--host 127.0.0.1] [--quiet]
 *
 * Then point the app at it in .env.local (or the shell):
 *   GOOGLE_API_BASE_URL=http://127.0.0.1:4020      GOOGLE_API_KEY=mock-google-key
 *   OPENAI_API_BASE_URL=http://127.0.0.1:4020/v1   OPENAI_API_KEY=mock-openai-key
 *   ELEVENLABS_API_BASE_URL=http://127.0.0.1:4020  ELEVENLABS_API_KEY=mock-elevenlabs-key
 *   BYTEPLUS_API_BASE_URL=http://127.0.0.1:4020/api/v3  BYTEPLUS_API_KEY=mock-byteplus-key
 */
import { parseArgs } from "node:util"

import { createMockProviders, DEFAULT_KEYS, DEFAULT_PORT, TRIGGERS } from "./mock.mjs"

if (process.env.NODE_ENV === "production") {
  console.error("[mock-providers] refusing to start with NODE_ENV=production: this mock is dev/test tooling only")
  process.exit(1)
}

const { values } = parseArgs({
  options: {
    port: { type: "string" },
    host: { type: "string" },
    quiet: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
})

if (values.help) {
  console.log(`Mock direct providers (dev/test only)

Usage: pnpm providers:mock [--port ${DEFAULT_PORT}] [--host 127.0.0.1] [--quiet]

Prompt triggers (anywhere in the prompt or text):
${[...TRIGGERS].map(([name, text]) => `  [mock:${name}]`.padEnd(20) + text).join("\n")}`)
  process.exit(0)
}

const port = values.port ?? process.env.MOCK_PROVIDERS_PORT
if (port !== undefined && !/^\d+$/.test(port)) {
  console.error(`[mock-providers] --port must be a whole number, got "${port}"`)
  process.exit(1)
}

let mock
try {
  mock = createMockProviders({
    port: port === undefined ? DEFAULT_PORT : Number(port),
    host: values.host ?? process.env.MOCK_PROVIDERS_HOST ?? "127.0.0.1",
    ...(values.quiet ? { log: () => {} } : {}),
  })
} catch (error) {
  console.error(`[mock-providers] ${error.message}`)
  process.exit(1)
}

const url = await mock.listen().catch((error) => {
  console.error(`[mock-providers] could not listen: ${error.message}`)
  process.exit(1)
})

console.log(`Mock direct providers (dev/test only) on ${url}
  App settings:
    GOOGLE_API_BASE_URL=${url}  GOOGLE_API_KEY=${DEFAULT_KEYS.google}
    OPENAI_API_BASE_URL=${url}/v1  OPENAI_API_KEY=${DEFAULT_KEYS.openai}
    ELEVENLABS_API_BASE_URL=${url}  ELEVENLABS_API_KEY=${DEFAULT_KEYS.elevenlabs}
    BYTEPLUS_API_BASE_URL=${url}/api/v3  BYTEPLUS_API_KEY=${DEFAULT_KEYS.byteplus}
  Prompt triggers: ${[...TRIGGERS.keys()].map((name) => `[mock:${name}]`).join(" ")}`)

for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await mock.close()
    process.exit(0)
  })
