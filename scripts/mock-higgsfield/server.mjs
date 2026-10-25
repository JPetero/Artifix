#!/usr/bin/env node
/**
 * Mock Higgsfield REST API for local development and end-to-end tests.
 * Dev/test tooling only: it binds loopback only and refuses NODE_ENV=production.
 *
 *   pnpm hf:mock [--port 4010] [--fast] ...
 *   node scripts/mock-higgsfield/server.mjs --help
 *
 * Then point the app at it in .env.local:
 *   HF_API_BASE_URL=http://127.0.0.1:4010
 *   HF_CREDENTIALS=mock_id:mock_secret
 *   HF_WEBHOOK_SIGNING_SECRET=<the whsec_ secret printed at startup>
 */
import { parseArgs } from "node:util"
import {
  createMockHiggsfield,
  DEFAULT_CREDENTIALS,
  DEFAULT_PORT,
  DEFAULT_WEBHOOK_SECRET,
  TRIGGERS,
} from "./mock.mjs"

const HELP = `Mock Higgsfield API (dev/test only)

Usage: pnpm hf:mock [options]      (or: node scripts/mock-higgsfield/server.mjs [options])

Options (flag / environment variable / default):
  --port <n>             MOCK_HF_PORT              ${DEFAULT_PORT} (0 = any free port)
  --host <host>          MOCK_HF_HOST              127.0.0.1 (loopback only)
  --credentials <id:s>   MOCK_HF_CREDENTIALS       ${DEFAULT_CREDENTIALS} (comma-separated list allowed)
  --webhook-secret <s>   MOCK_HF_WEBHOOK_SECRET    a fixed whsec_ test secret; "none" = unsigned
                                                   deliveries; two comma-separated secrets = rotation
  --public-url <url>     MOCK_HF_PUBLIC_URL        http://<host>:<port> (base of returned URLs)
  --fast                 MOCK_HF_FAST=1            test timings (30 ms queued, 60 ms running)
  --queued-ms <n>        MOCK_HF_QUEUED_MS         1000 (fast: 30)
  --running-ms <n>       MOCK_HF_RUNNING_MS        3000 (fast: 60)
  --slow-ms <n>          MOCK_HF_SLOW_MS           20000 (fast: 2000), queued time of [mock:slow]
  --retry-after <s>      MOCK_HF_RETRY_AFTER       2 (fast: 1), Retry-After of injected 429s
  --quiet                MOCK_HF_QUIET=1           no per-request log lines
  --help

Prompt triggers (case-insensitive, anywhere in "prompt"):
${[...TRIGGERS]
  .map(([name, text]) => `  [mock:${name}]`.padEnd(24) + text)
  .join("\n")}

Header X-Mock-Fail: 429|500|503 on a submit forces that error for that call.
`

const env = process.env
const { values } = parseArgs({
  options: {
    port: { type: "string" },
    host: { type: "string" },
    credentials: { type: "string" },
    "webhook-secret": { type: "string" },
    "public-url": { type: "string" },
    fast: { type: "boolean" },
    "queued-ms": { type: "string" },
    "running-ms": { type: "string" },
    "slow-ms": { type: "string" },
    "retry-after": { type: "string" },
    quiet: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
})

if (values.help) {
  console.log(HELP)
  process.exit(0)
}

if (env.NODE_ENV === "production") {
  console.error(
    "[mock-hf] refusing to start with NODE_ENV=production: this mock is dev/test tooling only"
  )
  process.exit(1)
}

function int(name, value) {
  if (value === undefined || value === "") return undefined
  if (!/^\d+$/.test(value)) {
    console.error(`[mock-hf] ${name} must be a whole number, got "${value}"`)
    process.exit(1)
  }
  return Number(value)
}

const flag = (value, envValue) =>
  value ?? (envValue === "1" || envValue === "true")
/** The flag, else the environment variable; empty strings count as unset. */
const pick = (value, envValue) => value ?? (envValue || undefined)

let mock
try {
  mock = createMockHiggsfield({
    port: int("--port", pick(values.port, env.MOCK_HF_PORT)) ?? DEFAULT_PORT,
    host: pick(values.host, env.MOCK_HF_HOST),
    credentials: pick(values.credentials, env.MOCK_HF_CREDENTIALS),
    webhookSecret: pick(values["webhook-secret"], env.MOCK_HF_WEBHOOK_SECRET),
    publicUrl: pick(values["public-url"], env.MOCK_HF_PUBLIC_URL),
    fast: flag(values.fast, env.MOCK_HF_FAST),
    queuedMs: int("--queued-ms", values["queued-ms"] ?? env.MOCK_HF_QUEUED_MS),
    runningMs: int(
      "--running-ms",
      values["running-ms"] ?? env.MOCK_HF_RUNNING_MS
    ),
    slowMs: int("--slow-ms", values["slow-ms"] ?? env.MOCK_HF_SLOW_MS),
    retryAfterSeconds: int(
      "--retry-after",
      values["retry-after"] ?? env.MOCK_HF_RETRY_AFTER
    ),
    log: flag(values.quiet, env.MOCK_HF_QUIET) ? false : undefined,
  })
} catch (error) {
  console.error(`[mock-hf] ${error.message}`)
  process.exit(1)
}

const url = await mock.listen().catch((error) => {
  console.error(`[mock-hf] could not listen: ${error.message}`)
  process.exit(1)
})

const { config } = mock
const defaultCreds =
  config.credentials.length === 1 &&
  config.credentials[0] === DEFAULT_CREDENTIALS
const secretLine = !config.secrets.length
  ? "(none: webhook deliveries are unsigned)"
  : config.secrets.length === 1 && config.secrets[0] === DEFAULT_WEBHOOK_SECRET
    ? DEFAULT_WEBHOOK_SECRET
    : "(custom secret, not printed)"
console.log(`Mock Higgsfield API (dev/test only) on ${url}
  ${mock.endpoints.size} model endpoints, timings: queued ${config.queuedMs} ms, running ${config.runningMs} ms
  App settings (.env.local):
    HF_API_BASE_URL=${url}
    HF_CREDENTIALS=${defaultCreds ? DEFAULT_CREDENTIALS : `${config.credentials[0].split(":")[0]}:<your secret>`}
    HF_WEBHOOK_SIGNING_SECRET=${secretLine}
  Prompt triggers: ${[...TRIGGERS.keys()]
    .map((name) => `[mock:${name}]`)
    .join(" ")}
  --help lists every option.`)

let stopping = false
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    if (stopping) process.exit(1)
    stopping = true
    await mock.close()
    process.exit(0)
  })
