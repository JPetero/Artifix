import "server-only"

import { getCollections } from "@/lib/db/collections"
import { uuidV4 } from "@/lib/db/schemas"
import { parseWebhookEnvelope } from "@/lib/higgsfield/parse"
import {
  verifyWebhookSignature,
  verifyWebhookToken,
} from "@/lib/higgsfield/webhook"
import { isDuplicateKeyError } from "@/lib/studio/server-db"

import { COPY_MAX_MS } from "./config"
import { finalizeGeneration, type FinalizeOptions } from "./finalize"
import { copyOutputs } from "./outputs"
import { recordAccepted } from "./transitions"

/**
 * POST /api/webhooks/higgsfield?gid=&t= (decision 13.4), in this order:
 *
 * 1. Token: constant-time HMAC check of `gid`. Mismatch (or webhooks off): 404.
 * 2. Signature: Standard Webhooks over the raw body when
 *    HF_WEBHOOK_SIGNING_SECRET is set. Unsigned or invalid: 400.
 * 3. Envelope: `request_id` and `status` must be present, and the request id
 *    must match the generation's (adopted when the submit receipt was lost).
 * 4. Dedupe: one `hf_webhook_events` row per {requestId, status}, with the
 *    `webhook-id`; a redelivery of an event already processed answers 200.
 * 5. Re-fetch `GET /requests/{id}/status` and finalize from that, never from
 *    the payload (finalize.ts). The output copy runs after the response
 *    (`defer`), so Higgsfield gets its 2xx well within 10 s.
 *
 * 5xx only for transient trouble on our side (database, our status fetch),
 * since Higgsfield retries 5xx for about two hours and never retries a 4xx.
 */

const MAX_BODY_BYTES = 1024 * 1024

export type WebhookDeps = {
  /** Runs work after the response is sent (Next's `after`). */
  defer: (task: () => Promise<unknown>) => void
  finalize?: FinalizeOptions
}

export async function handleHiggsfieldWebhook(
  request: Request,
  deps: WebhookDeps
): Promise<Response> {
  const url = new URL(request.url)
  const gid = url.searchParams.get("gid")
  if (
    !gid ||
    !uuidV4.safeParse(gid).success ||
    !verifyWebhookToken(gid, url.searchParams.get("t"))
  )
    return reply(404, { error: "Not found" })

  const raw = await readBody(request)
  if (raw === null) return reply(413, { error: "Payload too large" })
  const signature = verifyWebhookSignature(raw, request.headers)
  if (!signature.ok) {
    console.warn("[webhook] signature rejected", {
      generationId: gid,
      reason: signature.reason,
    })
    return reply(400, { error: "Invalid signature" })
  }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return reply(400, { error: "Invalid body" })
  }
  const envelope = parseWebhookEnvelope(json)
  if (!envelope) return reply(400, { error: "Invalid envelope" })

  try {
    const { generations, hfWebhookEvents } = await getCollections()
    const doc = await generations.findOne(
      { _id: gid },
      { projection: { hfRequestId: 1, deletedAt: 1, status: 1 } }
    )
    // A URL we issued for a run that no longer exists: nothing to do.
    if (!doc) return reply(200, { ok: true, ignored: true })
    if (doc.hfRequestId && doc.hfRequestId !== envelope.requestId) {
      console.error("[webhook][alert] request id does not match", {
        generationId: gid,
        requestId: envelope.requestId,
      })
      return reply(400, { error: "Request mismatch" })
    }

    const event = {
      requestId: envelope.requestId,
      status: envelope.status.slice(0, 40),
      ...(signature.webhookId
        ? { webhookId: signature.webhookId.slice(0, 200) }
        : {}),
      receivedAt: new Date(),
    }
    try {
      await hfWebhookEvents.insertOne(event)
    } catch (caught) {
      if (!isDuplicateKeyError(caught)) throw caught
      const seen = await hfWebhookEvents.findOne({
        requestId: event.requestId,
        status: event.status,
      })
      if (seen?.processedAt) return reply(200, { ok: true, duplicate: true })
      // Seen but not processed (our last attempt failed): process it again.
    }

    // The receipt was lost: the token proves the URL is ours, and the
    // status re-fetch below proves the request is our account's.
    if (!doc.hfRequestId) {
      const adopted = await recordAccepted(gid, {
        requestId: envelope.requestId,
        status: "queued",
      })
      // We closed (and refunded) the run while Higgsfield ran it: it is
      // terminal there now (webhooks are), so it may be billed.
      if (adopted === "orphaned")
        console.error("[webhook][alert] delivery for a run we already closed", {
          generationId: gid,
          requestId: envelope.requestId,
          status: event.status,
        })
    }

    const result = doc.deletedAt
      ? null
      : await finalizeGeneration(
          { generationId: gid },
          { timeoutMs: 4000, attempts: 2, ...deps.finalize, copy: "defer" }
        )
    await hfWebhookEvents.updateOne(
      { requestId: event.requestId, status: event.status },
      { $set: { processedAt: new Date() } }
    )
    if (result?.copyQueued) {
      // The route's maxDuration (300 s) bounds the deferred copy.
      const deadline = Date.now() + COPY_MAX_MS
      deps.defer(() =>
        copyOutputs(gid, { deadline }).catch((caught: unknown) => {
          console.error("[webhook] deferred copy failed", {
            generationId: gid,
            name: caught instanceof Error ? caught.name : typeof caught,
          })
        })
      )
    }
    return reply(200, { ok: true })
  } catch (caught) {
    console.error("[webhook] could not process the delivery", {
      generationId: gid,
      requestId: envelope.requestId,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return reply(503, { error: "Try again" })
  }
}

async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0")
  if (declared > MAX_BODY_BYTES) return null
  const text = await request.text()
  return Buffer.byteLength(text) > MAX_BODY_BYTES ? null : text
}

function reply(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  })
}
