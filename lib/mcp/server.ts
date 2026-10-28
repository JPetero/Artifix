import "server-only"

import {
  findActiveKey,
  touchLastUsed,
  type AuthenticatedKey,
} from "@/lib/api-keys/read"
import { bearerKey } from "@/lib/api-keys/keys"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { getEnv } from "@/lib/env"
import {
  API_KEY_RATE_LIMITS,
  clientIp,
  consumeRateLimit,
} from "@/lib/rate-limit"

import {
  APP_ERRORS,
  classifyMessage,
  discoverResult,
  ERA_METHODS,
  eraResult,
  initializeResult,
  isAllowedOrigin,
  resolveEra,
  rpcError,
  rpcResult,
  RPC_ERRORS,
  type HeaderReader,
  type RpcResponse,
} from "./protocol"
import { callTool, type ToolContext } from "./tools"
import { isToolName, TOOLS } from "./tool-defs"

/**
 * POST /api/mcp (decision 13.73): one JSON-RPC message (or a legacy batch)
 * in, `application/json` out. In order: the Origin check (403), the bearer
 * key (401 + WWW-Authenticate), the per-key rate limit (429), then the
 * message. Keys, prompts and bodies are never logged.
 */

/** Requests larger than this are refused (prompts are at most 10,000 characters). */
const MAX_BODY_BYTES = 256 * 1024
const MAX_BATCH = 20

export type McpDeps = {
  /** Tests: the Higgsfield client and provider stubs for generate. */
  submitDeps?: ToolContext["submitDeps"]
  /** Tests: browser origins besides APP_URL that may call the endpoint. */
  allowedOrigins?: readonly string[]
}

const NO_STORE = { "Cache-Control": "no-store" }

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...NO_STORE,
      ...headers,
    },
  })
}

function accepted(): Response {
  return new Response(null, { status: 202, headers: NO_STORE })
}

function unauthorized(message: string, invalid: boolean): Response {
  return json(401, rpcError(undefined, APP_ERRORS.unauthorized, message), {
    "WWW-Authenticate": invalid
      ? 'Bearer realm="artifix", error="invalid_token"'
      : 'Bearer realm="artifix"',
  })
}

function retryAfter(resetAt: Date): string {
  return String(Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000)))
}

/** Methods not allowed on the endpoint (GET and DELETE): 405. */
export function methodNotAllowed(): Response {
  return new Response(null, {
    status: 405,
    headers: { Allow: "POST", ...NO_STORE },
  })
}

export async function handleMcpPost(
  request: Request,
  deps: McpDeps = {}
): Promise<Response> {
  const origin = request.headers.get("origin")
  const allowed = [getEnv().APP_URL, ...(deps.allowedOrigins ?? [])]
  if (!isAllowedOrigin(origin, allowed))
    return json(
      403,
      rpcError(undefined, APP_ERRORS.forbidden, "Origin not allowed.")
    )

  const header = request.headers.get("authorization")
  const presented = bearerKey(header)
  if (!presented)
    return unauthorized(
      header
        ? "Invalid API key. Create one at /account/api-keys and send it as Authorization: Bearer afx_…"
        : "Missing API key. Send Authorization: Bearer afx_… (create a key at /account/api-keys).",
      Boolean(header)
    )
  if (!isDatabaseConfigured())
    return json(
      503,
      rpcError(
        undefined,
        RPC_ERRORS.internalError,
        "Artifix is unavailable right now."
      )
    )

  let key: AuthenticatedKey | null
  try {
    key = await findActiveKey(presented)
    if (!key) {
      const ip = clientIp(request.headers)
      if (ip) {
        const failures = await consumeRateLimit(
          API_KEY_RATE_LIMITS.mcpAuthFailure,
          ip
        )
        if (!failures.allowed)
          return json(
            429,
            rpcError(
              undefined,
              APP_ERRORS.rateLimited,
              "Too many requests with invalid keys. Wait a minute."
            ),
            { "Retry-After": retryAfter(failures.resetAt) }
          )
      }
      return unauthorized(
        "This API key is not valid or was revoked. Create a new one at /account/api-keys.",
        true
      )
    }
    const limit = await consumeRateLimit(
      API_KEY_RATE_LIMITS.mcpRequest,
      key.keyId
    )
    if (!limit.allowed)
      return json(
        429,
        rpcError(
          undefined,
          APP_ERRORS.rateLimited,
          "Too many requests for this API key. Wait a minute."
        ),
        { "Retry-After": retryAfter(limit.resetAt) }
      )
    await touchLastUsed(key.keyId).catch(() => undefined)
  } catch (caught) {
    console.error("[mcp] key check failed", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return json(
      503,
      rpcError(
        undefined,
        RPC_ERRORS.internalError,
        "Artifix is unavailable right now."
      )
    )
  }

  const declared = Number(request.headers.get("content-length") ?? "0")
  if (declared > MAX_BODY_BYTES)
    return json(
      413,
      rpcError(undefined, RPC_ERRORS.invalidRequest, "Request too large.")
    )
  let text: string
  try {
    text = await request.text()
  } catch {
    return json(
      400,
      rpcError(
        undefined,
        RPC_ERRORS.parseError,
        "Could not read the request body."
      )
    )
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES)
    return json(
      413,
      rpcError(undefined, RPC_ERRORS.invalidRequest, "Request too large.")
    )
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return json(400, rpcError(undefined, RPC_ERRORS.parseError, "Parse error"))
  }

  const ctx: ToolContext = {
    userId: key.userId,
    key,
    ...(deps.submitDeps ? { submitDeps: deps.submitDeps } : {}),
  }

  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > MAX_BATCH)
      return json(
        400,
        rpcError(
          undefined,
          RPC_ERRORS.invalidRequest,
          body.length === 0
            ? "Empty batch."
            : `At most ${MAX_BATCH} messages per batch.`
        )
      )
    const replies: RpcResponse[] = []
    for (const item of body) {
      const reply = await handleMessage(item, request.headers, ctx, true)
      if (reply.body) replies.push(reply.body)
    }
    return replies.length ? json(200, replies) : accepted()
  }

  const reply = await handleMessage(body, request.headers, ctx, false)
  return reply.body ? json(reply.status, reply.body) : accepted()
}

type Reply = { status: number; body: RpcResponse | null }

/**
 * One JSON-RPC message. Notifications and stray responses get no body
 * (202). In a batch, the modern era is refused: its headers describe one
 * message only.
 */
export async function handleMessage(
  value: unknown,
  headers: HeaderReader,
  ctx: ToolContext,
  inBatch: boolean
): Promise<Reply> {
  const message = classifyMessage(value)
  if (message.kind === "notification" || message.kind === "response")
    return { status: 202, body: null }
  if (message.kind === "invalid")
    return {
      status: 400,
      body: rpcError(message.id, RPC_ERRORS.invalidRequest, message.reason),
    }
  const req = message.message
  const era = resolveEra(req, headers)
  if (!era.ok)
    return {
      status: era.status,
      body: rpcError(req.id, era.error.code, era.error.message, era.error.data),
    }
  const kind = era.era.era
  if (inBatch && kind === "modern")
    return {
      status: 400,
      body: rpcError(
        req.id,
        RPC_ERRORS.invalidRequest,
        "Batches are not part of protocol 2026-07-28. Send one request per POST."
      ),
    }
  if (!ERA_METHODS[kind].includes(req.method))
    return {
      status: kind === "modern" ? 404 : 200,
      body: rpcError(
        req.id,
        RPC_ERRORS.methodNotFound,
        `Method not found: ${req.method.slice(0, 80)}`
      ),
    }

  const params = req.params ?? {}
  switch (req.method) {
    case "initialize":
      return {
        status: 200,
        body: rpcResult(req.id, initializeResult(params.protocolVersion)),
      }
    case "server/discover":
      return {
        status: 200,
        body: rpcResult(req.id, eraResult(kind, discoverResult())),
      }
    case "ping":
      return { status: 200, body: rpcResult(req.id, eraResult(kind, {})) }
    case "tools/list":
      return {
        status: 200,
        body: rpcResult(
          req.id,
          eraResult(kind, {
            tools: TOOLS.map((tool) => ({ ...tool })),
            ...(kind === "modern"
              ? { ttlMs: 300_000, cacheScope: "public" }
              : {}),
          })
        ),
      }
    case "tools/call": {
      const name = params.name
      const args = params.arguments
      if (typeof name !== "string")
        return {
          status: 200,
          body: rpcError(
            req.id,
            RPC_ERRORS.invalidParams,
            "params.name must be a tool name."
          ),
        }
      if (!isToolName(name))
        return {
          status: 200,
          body: rpcError(
            req.id,
            RPC_ERRORS.invalidParams,
            `Unknown tool: ${name.slice(0, 80)}`
          ),
        }
      if (
        args !== undefined &&
        (typeof args !== "object" || args === null || Array.isArray(args))
      )
        return {
          status: 200,
          body: rpcError(
            req.id,
            RPC_ERRORS.invalidParams,
            "params.arguments must be an object."
          ),
        }
      const result = await callTool(name, args ?? {}, ctx)
      return {
        status: 200,
        body: rpcResult(req.id, eraResult(kind, { ...result })),
      }
    }
  }
  return {
    status: 200,
    body: rpcError(req.id, RPC_ERRORS.methodNotFound, "Method not found"),
  }
}
