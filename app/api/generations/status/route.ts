import { NextResponse } from "next/server"

import { getCurrentUserId, SIGN_IN_REQUIRED } from "@/lib/auth/current-user"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4 } from "@/lib/db/schemas"
import { MAX_STATUS_IDS } from "@/lib/generations/config"
import { readGenerationStatuses } from "@/lib/generations/status"
import { consumeRateLimit, USER_RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/generations/status?ids=a,b,c (brief §7 Client status, decision
 * 13.5). Reads MongoDB only, never Higgsfield. Answers
 * `{ items: [{ id, status, outputs, error }], notFound: [...] }` for the
 * caller's own generations; ids that are not theirs read as not found, and
 * when none of the ids is theirs the answer is 404. Up to MAX_STATUS_IDS
 * generation ids per call; rate-limited per user (USER_RATE_LIMITS.status).
 */
export async function GET(request: Request): Promise<NextResponse> {
  const userId = await getCurrentUserId()
  if (!userId) return reply(401, { error: SIGN_IN_REQUIRED.generate })

  const raw = new URL(request.url).searchParams.get("ids") ?? ""
  const ids = [...new Set(raw.split(",").map((id) => id.trim()))].filter(
    Boolean
  )
  if (
    ids.length === 0 ||
    ids.length > MAX_STATUS_IDS ||
    !ids.every((id) => uuidV4.safeParse(id).success)
  )
    return reply(400, { error: "Invalid generation ids." })
  if (!isDatabaseConfigured())
    return reply(503, { error: "Your library is unavailable right now." })

  try {
    const limit = await consumeRateLimit(USER_RATE_LIMITS.status, userId)
    if (!limit.allowed)
      return reply(
        429,
        { error: "Too many status checks. Slow down." },
        {
          "Retry-After": String(
            Math.max(
              1,
              Math.ceil((limit.resetAt.getTime() - Date.now()) / 1000)
            )
          ),
        }
      )
    const result = await readGenerationStatuses(userId, ids)
    if (result.items.length === 0)
      return reply(404, { error: "Generation not found.", ...result })
    return reply(200, result)
  } catch (caught) {
    console.error("[status] could not read generation statuses", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return reply(503, { error: "Your library is unavailable right now." })
  }
}

function reply(
  status: number,
  body: object,
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  })
}
