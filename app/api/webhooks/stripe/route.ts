import { handleStripeWebhook } from "@/lib/billing/webhook"
import { runAfterResponse } from "@/lib/generations/defer"

// Node runtime: signature verification on the raw body, and MongoDB.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * POST /api/webhooks/stripe (brief §8): verifies the Stripe signature on the
 * raw body, dedupes on the event id, applies the event through the ledger
 * and answers 2xx. Receipts are sent after the response.
 */
export async function POST(request: Request): Promise<Response> {
  return handleStripeWebhook(request, {
    defer: (task) => runAfterResponse("billing", task),
  })
}
