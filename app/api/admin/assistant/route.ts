import { NextResponse } from "next/server"

import { ADMIN_WRITE_LIMIT } from "@/lib/admin/guard"
import {
  askAssistant,
  assistantStatus,
  LocalAiError,
  type AssistantMessage,
} from "@/lib/local-ai/assistant"
import { localGpuAccess, localGpuRuntime } from "@/lib/local-gpu/server"
import { consumeRateLimit } from "@/lib/rate-limit"

/**
 * The local prompt assistant (decision 13.55): admin with verified 2FA only,
 * never in production (the same gate as Local GPU mode). The model runs in
 * Ollama on this PC; nothing leaves the machine.
 * GET: whether Ollama runs and has the model.
 * POST JSON { messages, characterId? }: one assistant turn.
 */

export const dynamic = "force-dynamic"

const MAX_IMAGE_BASE64 = 8 * 1024 * 1024

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

export async function GET() {
  const access = await localGpuAccess()
  if (!access.ok) return fail(access.status, access.message)
  return NextResponse.json(await assistantStatus(), {
    headers: { "Cache-Control": "no-store" },
  })
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin || origin !== new URL(request.url).origin)
    return fail(403, "Cross-origin request refused.")
  const access = await localGpuAccess()
  if (!access.ok) return fail(access.status, access.message)
  const limit = await consumeRateLimit(ADMIN_WRITE_LIMIT, access.admin.id)
  if (!limit.allowed) return fail(429, "Too many messages in a minute.")

  let body: { messages?: unknown; characterId?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return fail(400, "Send JSON.")
  }
  const messages = parseMessages(body.messages)
  if (!messages) return fail(400, "Send at least one message.")

  let character
  if (typeof body.characterId === "string" && body.characterId) {
    const found = await localGpuRuntime(access.config).characters.get(
      body.characterId
    )
    if (!found) return fail(400, "Unknown character.")
    character = {
      name: found.name,
      prompt: found.prompt,
      negative: found.negative,
    }
  }

  await freeIdleComfyUi(access.config.url)
  try {
    return NextResponse.json(await askAssistant({ messages, character }))
  } catch (error) {
    if (error instanceof LocalAiError) return fail(503, error.message)
    throw error
  }
}

/**
 * ComfyUI keeps its last model in VRAM; with both on one 8 GB card the
 * assistant spills to the processor (a 40 s answer took 222 s). When the
 * queue is empty, ask ComfyUI to unload; its next job reloads the model.
 */
async function freeIdleComfyUi(url: string): Promise<void> {
  try {
    const queue = (await (
      await fetch(`${url}/queue`, { signal: AbortSignal.timeout(2000) })
    ).json()) as { queue_running?: unknown[]; queue_pending?: unknown[] }
    if (queue.queue_running?.length || queue.queue_pending?.length) return
    await fetch(`${url}/free`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    // ComfyUI not running: nothing to free.
  }
}

function parseMessages(value: unknown): AssistantMessage[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const out: AssistantMessage[] = []
  for (const item of value.slice(-20)) {
    if (!item || typeof item !== "object") return null
    const { role, content, images } = item as Record<string, unknown>
    if (role !== "user" && role !== "assistant") return null
    if (typeof content !== "string") return null
    const pictures = Array.isArray(images)
      ? images
          .filter(
            (i): i is string =>
              typeof i === "string" &&
              i.length <= MAX_IMAGE_BASE64 &&
              /^[A-Za-z0-9+/=]+$/.test(i)
          )
          .slice(0, 2)
      : []
    out.push({
      role,
      content,
      ...(pictures.length ? { images: pictures } : {}),
    })
  }
  return out.at(-1)?.role === "user" ? out : null
}
