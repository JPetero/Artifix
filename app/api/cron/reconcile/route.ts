import { createHash, timingSafeEqual } from "node:crypto"

import { NextResponse } from "next/server"

import { isDatabaseConfigured } from "@/lib/db/mongo"
import { getEnv } from "@/lib/env"
import { reconcile } from "@/lib/generations/reconcile"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * GET /api/cron/reconcile, called by Vercel Cron every minute (vercel.json,
 * decision 13.6) with `Authorization: Bearer ${CRON_SECRET}`. Runs one
 * batch-limited, idempotent reconciler tick (lib/generations/reconcile.ts)
 * and answers with its counts. Without CRON_SECRET it does not exist (404).
 */
export async function GET(request: Request): Promise<NextResponse> {
  const secret = getEnv().CRON_SECRET
  if (!secret) return reply(404, { error: "Not found" })
  if (!matches(request.headers.get("authorization"), `Bearer ${secret}`))
    return reply(401, { error: "Unauthorized" })
  if (!isDatabaseConfigured()) return reply(503, { error: "Unavailable" })
  try {
    const summary = await reconcile()
    return reply(200, { ok: true, ...summary })
  } catch (caught) {
    console.error("[reconcile] tick failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return reply(500, { error: "Reconcile failed" })
  }
}

/** Constant time, whatever the lengths. */
function matches(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}

function reply(status: number, body: object): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })
}
