import { after } from "next/server"

import { handleHiggsfieldWebhook } from "@/lib/generations/webhook"

// Node runtime: the handler verifies the raw body and talks to MongoDB.
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// The response goes out fast; `after` keeps the output copy running.
export const maxDuration = 300

/**
 * POST /api/webhooks/higgsfield?gid={generationId}&t={token} (decision
 * 13.4): token → signature → dedupe → status re-fetch and finalize → 2xx.
 * The copy of completed outputs to storage runs after the response.
 */
export async function POST(request: Request): Promise<Response> {
  return handleHiggsfieldWebhook(request, {
    defer: (task) => after(task),
  })
}
