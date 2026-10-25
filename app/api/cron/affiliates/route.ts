import { createHash, timingSafeEqual } from "node:crypto"

import { NextResponse } from "next/server"

import { runAffiliateCron } from "@/lib/affiliates/cron"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { getEnv } from "@/lib/env"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * GET /api/cron/affiliates (decision 13.30), called by Vercel Cron
 * (vercel.json) with `Authorization: Bearer ${CRON_SECRET}`: releases
 * commissions whose refund hold has passed, settles open payouts with
 * their providers and retries pending Stripe promotion codes. Idempotent
 * and batch-limited. Without CRON_SECRET it does not exist (404).
 */
export async function GET(request: Request): Promise<NextResponse> {
  const secret = getEnv().CRON_SECRET
  if (!secret) return reply(404, { error: "Not found" })
  if (!matches(request.headers.get("authorization"), `Bearer ${secret}`))
    return reply(401, { error: "Unauthorized" })
  if (!isDatabaseConfigured()) return reply(503, { error: "Unavailable" })
  try {
    return reply(200, { ok: true, ...(await runAffiliateCron()) })
  } catch (caught) {
    console.error("[affiliates] cron failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return reply(500, { error: "Affiliate cron failed" })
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
