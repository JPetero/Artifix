import { NextResponse } from "next/server"

import { isLookupSource, loadLookup, LookupError } from "@/generation/lookups"
import { getCurrentUserId } from "@/lib/auth/current-user"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { consumeRateLimit, USER_RATE_LIMITS } from "@/lib/rate-limit"

/**
 * GET → `{ options: [{ value, label, preview? }] }` for one lookup list
 * (decision 3.14), such as Genjutsu's Restyle presets. Signed-in users only;
 * the platform key stays on the server and the list is cached there.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ source: string }> }
): Promise<NextResponse> {
  const userId = await getCurrentUserId()
  if (!userId) return failure(401, "Sign in to see these options.")

  const { source } = await params
  if (!isLookupSource(source)) return failure(404, "Unknown option list.")
  if (!(await withinLimit(userId)))
    return failure(429, "Too many requests. Wait a moment and try again.")
  try {
    const options = await loadLookup(source)
    return NextResponse.json(
      { options },
      { headers: { "Cache-Control": "private, max-age=300" } }
    )
  } catch (error) {
    if (error instanceof LookupError)
      return failure(error.status, error.message)
    console.error("[lookups] Unexpected failure", {
      name: error instanceof Error ? error.name : typeof error,
    })
    return failure(503, "These options are unavailable right now.")
  }
}

/** Per-user limit (decision 13.35). Lists are cached, so a database error lets the request through. */
async function withinLimit(userId: string): Promise<boolean> {
  if (!isDatabaseConfigured()) return true
  try {
    return (await consumeRateLimit(USER_RATE_LIMITS.lookup, userId)).allowed
  } catch {
    return true
  }
}

function failure(status: number, error: string): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}
