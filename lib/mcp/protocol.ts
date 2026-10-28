/**
 * The Model Context Protocol over Streamable HTTP, by hand (decision 13.73).
 * Pure: JSON-RPC 2.0 parsing, protocol-version handling and response
 * shapes, so tests can exercise them without a server.
 *
 * Dual-era and stateless (spec 2026-07-28, "Versioning: Backward
 * Compatibility"):
 *
 * - modern (2026-07-28): no handshake. Every request carries its version and
 *   client capabilities in `params._meta`, mirrored in the
 *   `MCP-Protocol-Version`, `Mcp-Method` and (tools/call) `Mcp-Name`
 *   headers, which must match the body (400 + HeaderMismatch -32020).
 *   `server/discover` lists our versions; an unsupported version answers
 *   400 + UnsupportedProtocolVersion -32022; an unknown method 404 + -32601.
 *   Results carry `resultType: "complete"` and our serverInfo in `_meta`.
 * - legacy (2025-03-26 … 2025-11-25): the `initialize` handshake, answered
 *   with the client's version when we support it, else our latest legacy
 *   version; later requests carry `MCP-Protocol-Version` (absent: treated
 *   as 2025-03-26, as the spec allows). We never mint `Mcp-Session-Id`: the
 *   server keeps no session state, so any instance can answer any request.
 *
 * Notifications (and stray responses) are accepted with 202 and no body.
 * JSON-RPC batches (2025-03-26 only) are answered as an array.
 */

export const SERVER_INFO = {
  name: "artifix",
  title: "Artifix",
  version: "1.0.0",
} as const

export const MODERN_VERSIONS = ["2026-07-28"] as const
export const LEGACY_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
] as const
/** Newest first. */
export const SUPPORTED_VERSIONS: readonly string[] = [
  ...MODERN_VERSIONS,
  ...LEGACY_VERSIONS,
]
export const LATEST_LEGACY_VERSION = LEGACY_VERSIONS[0]
/** A legacy request without MCP-Protocol-Version (spec: MAY assume 2025-03-26). */
export const HEADERLESS_VERSION = "2025-03-26"

export const META = {
  protocolVersion: "io.modelcontextprotocol/protocolVersion",
  clientCapabilities: "io.modelcontextprotocol/clientCapabilities",
  serverInfo: "io.modelcontextprotocol/serverInfo",
} as const

/** JSON-RPC 2.0 and MCP error codes. */
export const RPC_ERRORS = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
} as const

/**
 * Our own codes, outside the JSON-RPC reserved range (-32768 … -32000), as
 * the spec asks for application errors.
 */
export const APP_ERRORS = {
  unauthorized: -31001,
  forbidden: -31003,
  rateLimited: -31029,
} as const

export const INSTRUCTIONS =
  "Artifix generates images, videos and audio with the account's credits, exactly like the Artifix website. Call list_models to pick a model and its settings, estimate_cost to quote a run, generate to start one (it runs in the background), then get_generation until it is completed to get the result URL. get_balance shows the credits left."

export type JsonRpcId = string | number

export type RpcError = { code: number; message: string; data?: unknown }

export type RpcRequest = {
  jsonrpc: "2.0"
  id: JsonRpcId
  method: string
  params?: Record<string, unknown>
}

export type RpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: Record<string, unknown> }
  | { jsonrpc: "2.0"; id?: JsonRpcId; error: RpcError }

export type Classified =
  | { kind: "request"; message: RpcRequest }
  | { kind: "notification"; method: string }
  | { kind: "response" }
  | { kind: "invalid"; id?: JsonRpcId; reason: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is JsonRpcId {
  return (
    (typeof value === "string" && value.length <= 200) ||
    (typeof value === "number" && Number.isSafeInteger(value))
  )
}

/** Sorts one parsed JSON value into request, notification, response or invalid. */
export function classifyMessage(value: unknown): Classified {
  if (!isRecord(value) || value.jsonrpc !== "2.0")
    return {
      kind: "invalid",
      ...(isRecord(value) && isId(value.id) ? { id: value.id } : {}),
      reason: "Not a JSON-RPC 2.0 message.",
    }
  if (!("method" in value)) {
    if (("result" in value || "error" in value) && "id" in value)
      return { kind: "response" }
    return {
      kind: "invalid",
      ...(isId(value.id) ? { id: value.id } : {}),
      reason: "A JSON-RPC message needs a method.",
    }
  }
  const { method, params } = value
  const id = "id" in value ? value.id : undefined
  if (typeof method !== "string" || method.length === 0 || method.length > 200)
    return {
      kind: "invalid",
      ...(isId(id) ? { id } : {}),
      reason: "The method must be a non-empty string.",
    }
  if (params !== undefined && !isRecord(params))
    return {
      kind: "invalid",
      ...(isId(id) ? { id } : {}),
      reason: "params must be an object.",
    }
  if (!("id" in value)) return { kind: "notification", method }
  if (!isId(id))
    return {
      kind: "invalid",
      reason: "The id must be a string or an integer (not null).",
    }
  return {
    kind: "request",
    message: {
      jsonrpc: "2.0",
      id,
      method,
      ...(params ? { params } : {}),
    },
  }
}

export function rpcResult(
  id: JsonRpcId,
  result: Record<string, unknown>
): RpcResponse {
  return { jsonrpc: "2.0", id, result }
}

export function rpcError(
  id: JsonRpcId | undefined,
  code: number,
  message: string,
  data?: unknown
): RpcResponse {
  return {
    jsonrpc: "2.0",
    ...(id !== undefined ? { id } : {}),
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  }
}

/** A case-insensitive header reader (the Fetch API's Headers fits). */
export type HeaderReader = { get(name: string): string | null }

export type Era = { era: "modern" | "legacy"; version: string }

export type EraResult =
  { ok: true; era: Era } | { ok: false; status: number; error: RpcError }

function unsupported(requested: unknown): EraResult {
  return {
    ok: false,
    status: 400,
    error: {
      code: RPC_ERRORS.unsupportedVersion,
      message: "Unsupported protocol version",
      data: {
        supported: [...SUPPORTED_VERSIONS],
        requested: typeof requested === "string" ? requested : null,
      },
    },
  }
}

function mismatch(message: string): EraResult {
  return {
    ok: false,
    status: 400,
    error: { code: RPC_ERRORS.headerMismatch, message },
  }
}

/** `=?base64?…?=` header values (Mcp-Name), decoded; plain values as they are. */
export function decodeHeaderValue(value: string): string | null {
  const match = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(value)
  if (!match) return value
  try {
    const bytes = Uint8Array.from(atob(match[1]!), (c) => c.charCodeAt(0))
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * Which protocol era a request speaks, with the modern header checks.
 * `initialize` always selects the legacy handshake (its version is
 * negotiated by the handler).
 */
export function resolveEra(
  request: RpcRequest,
  headers: HeaderReader
): EraResult {
  const meta = isRecord(request.params?._meta) ? request.params._meta : {}
  const metaVersion = meta[META.protocolVersion]
  const headerVersion = headers.get("mcp-protocol-version")?.trim() || null

  if (request.method === "initialize")
    return { ok: true, era: { era: "legacy", version: "" } }

  const modern =
    metaVersion !== undefined ||
    (headerVersion !== null &&
      (MODERN_VERSIONS as readonly string[]).includes(headerVersion))
  if (!modern) {
    const version = headerVersion ?? HEADERLESS_VERSION
    if (!(LEGACY_VERSIONS as readonly string[]).includes(version))
      return unsupported(version)
    return { ok: true, era: { era: "legacy", version } }
  }

  if (typeof metaVersion !== "string")
    return {
      ok: false,
      status: 400,
      error: {
        code: RPC_ERRORS.invalidParams,
        message: `Missing params._meta["${META.protocolVersion}"].`,
      },
    }
  if (!(MODERN_VERSIONS as readonly string[]).includes(metaVersion))
    return unsupported(metaVersion)
  if (headerVersion === null)
    return mismatch("Missing MCP-Protocol-Version header.")
  if (headerVersion !== metaVersion)
    return mismatch(
      `Header mismatch: MCP-Protocol-Version header value '${headerVersion.slice(0, 40)}' does not match body value '${metaVersion}'.`
    )
  if (!isRecord(meta[META.clientCapabilities]))
    return {
      ok: false,
      status: 400,
      error: {
        code: RPC_ERRORS.invalidParams,
        message: `Missing params._meta["${META.clientCapabilities}"].`,
      },
    }
  const methodHeader = headers.get("mcp-method")
  if (methodHeader === null) return mismatch("Missing Mcp-Method header.")
  if (methodHeader !== request.method)
    return mismatch(
      "Header mismatch: Mcp-Method header value does not match the body's method."
    )
  if (request.method === "tools/call") {
    const raw = headers.get("mcp-name")
    if (raw === null) return mismatch("Missing Mcp-Name header.")
    const name = decodeHeaderValue(raw)
    if (name === null) return mismatch("Mcp-Name header is not valid base64.")
    if (name !== request.params?.name)
      return mismatch(
        "Header mismatch: Mcp-Name header value does not match the body's tool name."
      )
  }
  return { ok: true, era: { era: "modern", version: metaVersion } }
}

/** The version an `initialize` answers with: the client's when supported, else our latest legacy one. */
export function negotiateLegacyVersion(requested: unknown): string {
  return typeof requested === "string" &&
    (LEGACY_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LATEST_LEGACY_VERSION
}

/** The `initialize` result (legacy handshake). */
export function initializeResult(requested: unknown): Record<string, unknown> {
  return {
    protocolVersion: negotiateLegacyVersion(requested),
    capabilities: { tools: {} },
    serverInfo: { ...SERVER_INFO },
    instructions: INSTRUCTIONS,
  }
}

/** The `server/discover` result (modern). */
export function discoverResult(): Record<string, unknown> {
  return {
    supportedVersions: [...SUPPORTED_VERSIONS],
    capabilities: { tools: {} },
    instructions: INSTRUCTIONS,
    ttlMs: 3_600_000,
    cacheScope: "public",
  }
}

/** A result as the request's era expects it. */
export function eraResult(
  era: Era["era"],
  result: Record<string, unknown>
): Record<string, unknown> {
  if (era === "legacy") return result
  const meta = isRecord(result._meta) ? result._meta : {}
  return {
    resultType: "complete",
    ...result,
    _meta: { ...meta, [META.serverInfo]: { ...SERVER_INFO } },
  }
}

/** Methods each era answers. */
export const ERA_METHODS: Readonly<Record<Era["era"], readonly string[]>> = {
  legacy: ["initialize", "ping", "tools/list", "tools/call"],
  modern: ["server/discover", "ping", "tools/list", "tools/call"],
}

/**
 * Whether the request's Origin may call us: none (CLI and server clients
 * send none), or one of the allowed origins (our own site). Anything else is
 * a browser page elsewhere, refused with 403 (DNS-rebinding guard).
 */
export function isAllowedOrigin(
  origin: string | null,
  allowed: readonly string[]
): boolean {
  if (origin === null) return true
  let normalized: string
  try {
    normalized = new URL(origin).origin
  } catch {
    return false
  }
  return allowed.some((entry) => {
    try {
      return new URL(entry).origin === normalized
    } catch {
      return false
    }
  })
}
