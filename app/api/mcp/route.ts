import { handleMcpPost, methodNotAllowed } from "@/lib/mcp/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// A generate waits for the platform's submit answer (SUBMIT_DEADLINE_MS),
// like the generator pages' server action.
export const maxDuration = 300

/**
 * The Artifix MCP server (decision 13.73): Streamable HTTP, stateless, one
 * JSON-RPC message per POST answered with `application/json`. Customers
 * connect Claude Code, Claude Desktop or Cursor with a personal API key
 * (`Authorization: Bearer afx_…`, /account/api-keys). Every generation goes
 * through submitForUser, exactly like the website (lib/mcp/tools.ts).
 */
export async function POST(request: Request): Promise<Response> {
  return handleMcpPost(request)
}

/** No server-initiated stream and no sessions: 405, as the spec asks. */
export function GET(): Response {
  return methodNotAllowed()
}

export function DELETE(): Response {
  return methodNotAllowed()
}
