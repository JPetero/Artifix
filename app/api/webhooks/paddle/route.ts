import { handlePaddleWebhook } from "@/lib/billing/webhook"
import { runAfterResponse } from "@/lib/generations/defer"

// Node runtime: signature verification on the raw body, and MongoDB.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/webhooks/paddle (brief §8, decision 13.39): verifies the
 * Paddle-Signature HMAC on the raw body, dedupes on the event id, applies
 * the event through the ledger and answers 2xx. Receipts are sent after the
 * response.
 */
export async function POST(request: Request): Promise<Response> {
  return handlePaddleWebhook(request, {
    defer: (task) => runAfterResponse("billing", task),
  })
}
