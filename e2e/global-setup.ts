import { MongoClient } from "mongodb"

import { appEnv, E2E, isRemote } from "./stack/config"
import {
  killTree,
  portOpen,
  readState,
  runNode,
  startNode,
  waitFor,
  writeState,
} from "./stack/processes"

/**
 * Starts the local stack for `pnpm e2e` (decision 13.35), or does nothing
 * when E2E_BASE_URL points the suite at a deployment.
 *
 * 1. MongoDB on 27017: the running `pnpm db:dev`, else one started here.
 * 2. A fresh database (E2E.db, default artifix-e2e): dropped, then
 *    `db:init`, `db:seed:pricing` and `db:seed:presets`.
 * 3. The mock Higgsfield API (fast timings; `[mock:slow]` stays queued
 *    15 s so a cancel can land) and the mock providers.
 * 4. `next dev` on E2E.appPort with NEXT_DIST_DIR=.next-e2e, webhooks on
 *    (the mock delivers them to localhost), then the main pages compiled
 *    once so the first test does not wait for them.
 *
 * E2E_REUSE=1 keeps the mocks and the app running after the run and reuses
 * them next time (the database is still rebuilt).
 */
export default async function globalSetup(): Promise<void> {
  if (isRemote()) return
  const reuse = process.env.E2E_REUSE === "1"
  const previous = readState()
  const pids: number[] = []
  const env = appEnv()

  if (!(await portOpen(E2E.mongoPort))) {
    const db = startNode(["scripts/dev-db.mjs"], {}, "e2e-mongo.log")
    if (db.pid) pids.push(db.pid)
    await waitFor("MongoDB on 27017", () => portOpen(E2E.mongoPort), 90_000)
  }

  const client = new MongoClient(E2E.mongoUri, {
    serverSelectionTimeoutMS: 15_000,
  })
  try {
    await client.connect()
    await client.db(E2E.db).dropDatabase()
  } finally {
    await client.close()
  }
  const script = (name: string) => [
    "--conditions=react-server",
    "--env-file-if-exists=.env.local",
    `scripts/${name}`,
  ]
  runNode(script("db-init.ts"), env)
  runNode(script("seed-pricing.ts"), env)
  runNode(script("seed-presets.ts"), env)

  const appUp = await portOpen(E2E.appPort)
  if (appUp && !(reuse && previous?.reused))
    throw new Error(
      `Port ${E2E.appPort} is in use. Stop that process (or run with E2E_REUSE=1 after a reused run).`
    )

  if (!(await portOpen(E2E.hfPort))) {
    const hf = startNode(
      [
        "scripts/mock-higgsfield/server.mjs",
        "--port",
        String(E2E.hfPort),
        "--fast",
        "--slow-ms",
        "15000",
        "--quiet",
      ],
      {},
      "e2e-mock-higgsfield.log"
    )
    if (hf.pid) pids.push(hf.pid)
  }
  if (!(await portOpen(E2E.providersPort))) {
    const providers = startNode(
      [
        "scripts/mock-providers/server.mjs",
        "--port",
        String(E2E.providersPort),
        "--quiet",
      ],
      {},
      "e2e-mock-providers.log"
    )
    if (providers.pid) pids.push(providers.pid)
  }
  await waitFor("the mock Higgsfield API", () => portOpen(E2E.hfPort), 30_000)
  await waitFor("the mock providers", () => portOpen(E2E.providersPort), 30_000)

  if (!appUp) {
    const app = startNode(
      ["node_modules/next/dist/bin/next", "dev", "--port", String(E2E.appPort)],
      env,
      "e2e-app.log"
    )
    if (app.pid) pids.push(app.pid)
  }
  try {
    await waitFor(
      "next dev",
      async () => {
        try {
          const response = await fetch(`${E2E.appUrl}/api/pricing`)
          return response.ok
        } catch {
          return false
        }
      },
      180_000
    )
    // Compile the main pages once, so tests never wait on a cold compile.
    for (const path of [
      "/",
      "/login",
      "/login/2fa",
      "/login/2fa/setup",
      "/login/2fa/recovery",
      "/image",
      "/video",
      "/audio",
      "/assets",
      "/pricing",
      "/support",
      "/studios",
      "/studios/photo-roll",
      "/account",
      "/account/billing",
      "/account/affiliate",
      "/admin",
      "/admin/affiliates",
      "/admin/users",
      "/admin/security",
      "/community",
      "/g/00000000-0000-4000-8000-000000000000",
      "/api/generations/status?ids=00000000-0000-4000-8000-000000000000",
      "/api/lookups/elevenlabs-voices",
      "/media/u/warm-up.png",
    ])
      await fetch(`${E2E.appUrl}${path}`, { redirect: "manual" }).catch(
        () => undefined
      )
    // Route handlers that only take POST compile on their first call.
    for (const path of [
      "/api/webhooks/higgsfield",
      "/api/webhooks/paddle",
      "/api/upload",
    ])
      await fetch(`${E2E.appUrl}${path}`, { method: "POST", body: "{}" }).catch(
        () => undefined
      )
    await fetch(`${E2E.appUrl}/api/cron/reconcile`).catch(() => undefined)
  } catch (caught) {
    for (const pid of pids) killTree(pid)
    throw caught
  }
  writeState({
    pids: [...(reuse && previous?.reused ? previous.pids : []), ...pids],
    reused: reuse,
  })
}
