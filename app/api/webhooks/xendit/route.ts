import { createHash, timingSafeEqual } from "node:crypto"

import { NextResponse } from "next/server"
import { z } from "zod"

import { isDatabaseConfigured } from "@/lib/db/mongo"
import { getEnv } from "@/lib/env"
import { syncWithdrawalByProviderRef } from "@/lib/payouts/withdrawals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/webhooks/xendit (decision 13.30): Xendit's payout callbacks.
 * The `x-callback-token` header must equal XENDIT_CALLBACK_TOKEN (the
 * dashboard's verification token). The body only names the payout; its
 * status is re-read from Xendit's API, never trusted from the delivery.
 */

const bodySchema = z.object({
  data: z
    .object({
      id: z.string().max(200).optional(),
      payout_id: z.string().max(200).optional(),
      reference_id: z.string().max(200).optional(),
    })
    .optional(),
  id: z.string().max(200).optional(),
  reference_id: z.string().max(200).optional(),
})

function same(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest()
  const y = createHash("sha256").update(b).digest()
  return timingSafeEqual(x, y)
}

export async function POST(request: Request): Promise<NextResponse> {
  const token = getEnv().XENDIT_CALLBACK_TOKEN
  if (!token) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const given = request.headers.get("x-callback-token")
  if (!given || !same(given, token))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!isDatabaseConfigured())
    return NextResponse.json({ error: "Unavailable" }, { status: 503 })
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return NextResponse.json({ error: "Bad request" }, { status: 400 })
  const data = parsed.data.data ?? parsed.data
  const providerRef =
    ("payout_id" in data ? data.payout_id : undefined) ?? data.id
  try {
    await syncWithdrawalByProviderRef("gcash", {
      ...(providerRef ? { providerRef } : {}),
      ...(data.reference_id ? { requestId: data.reference_id } : {}),
    })
    return NextResponse.json({ received: true })
  } catch (caught) {
    console.error("[payouts] Xendit callback failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return NextResponse.json({ error: "Try again" }, { status: 500 })
  }
}
