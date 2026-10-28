import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { registerHooks } from "node:module"
import { test } from "node:test"

// The MCP server's pure parts (decision 13.73): JSON-RPC parsing, protocol
// era and version handling, the tools/list shape, API key material and the
// monthly cap arithmetic, and the text-only view of the catalog.
const root = new URL("../", import.meta.url)
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), root).href
      : specifier
    try {
      return nextResolve(target, context)
    } catch (error) {
      if (!target.startsWith(".") && !target.startsWith("file:")) throw error
      if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT")
        return nextResolve(`${target}/index.ts`, context)
      if (error.code === "ERR_MODULE_NOT_FOUND")
        return nextResolve(`${target}.ts`, context)
      throw error
    }
  },
})

const protocol = await import("../lib/mcp/protocol.ts")
const defs = await import("../lib/mcp/tool-defs.ts")
const keys = await import("../lib/api-keys/keys.ts")
const rules = await import("../lib/api-keys/rules.ts")
const models = await import("../lib/mcp/models.ts")
const { MODELS } = await import("../generation/catalog/index.ts")

const headers = (map = {}) => new Headers(map)
const META = (version = "2026-07-28") => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientCapabilities": {},
})

test("JSON-RPC messages are sorted into requests, notifications, responses and invalid ones", () => {
  assert.deepEqual(
    protocol.classifyMessage({ jsonrpc: "2.0", id: 1, method: "ping" }),
    { kind: "request", message: { jsonrpc: "2.0", id: 1, method: "ping" } }
  )
  assert.equal(
    protocol.classifyMessage({
      jsonrpc: "2.0",
      id: "a",
      method: "tools/list",
      params: {},
    }).kind,
    "request"
  )
  assert.deepEqual(
    protocol.classifyMessage({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    }),
    { kind: "notification", method: "notifications/initialized" }
  )
  assert.deepEqual(
    protocol.classifyMessage({ jsonrpc: "2.0", id: 3, result: {} }),
    { kind: "response" }
  )
  for (const bad of [
    null,
    [],
    "ping",
    { id: 1, method: "ping" },
    { jsonrpc: "1.0", id: 1, method: "ping" },
    { jsonrpc: "2.0", id: 1, method: "" },
    { jsonrpc: "2.0", id: 1, method: 5 },
    { jsonrpc: "2.0", id: 1, method: "ping", params: [1, 2] },
    { jsonrpc: "2.0", id: null, method: "ping" },
    { jsonrpc: "2.0", id: 1.5, method: "ping" },
    { jsonrpc: "2.0", id: 1 },
  ])
    assert.equal(
      protocol.classifyMessage(bad).kind,
      "invalid",
      JSON.stringify(bad)
    )
  // The id is echoed when it can be read.
  assert.equal(
    protocol.classifyMessage({ jsonrpc: "2.0", id: 7, method: "x", params: [] })
      .id,
    7
  )
})

test("error codes are the JSON-RPC and MCP ones, and app codes stay outside the reserved range", () => {
  assert.deepEqual(
    [
      protocol.RPC_ERRORS.parseError,
      protocol.RPC_ERRORS.invalidRequest,
      protocol.RPC_ERRORS.methodNotFound,
      protocol.RPC_ERRORS.invalidParams,
      protocol.RPC_ERRORS.internalError,
    ],
    [-32700, -32600, -32601, -32602, -32603]
  )
  assert.equal(protocol.RPC_ERRORS.headerMismatch, -32020)
  assert.equal(protocol.RPC_ERRORS.unsupportedVersion, -32022)
  for (const code of Object.values(protocol.APP_ERRORS))
    assert.ok(
      code > -32000 || code < -32768,
      `${code} is outside -32768…-32000`
    )
  assert.deepEqual(protocol.rpcError(undefined, -32700, "Parse error"), {
    jsonrpc: "2.0",
    error: { code: -32700, message: "Parse error" },
  })
  assert.deepEqual(protocol.rpcError(4, -32601, "nope", { x: 1 }), {
    jsonrpc: "2.0",
    id: 4,
    error: { code: -32601, message: "nope", data: { x: 1 } },
  })
})

test("initialize answers the client's version when supported, else the latest legacy one", () => {
  for (const version of ["2025-11-25", "2025-06-18", "2025-03-26"])
    assert.equal(protocol.initializeResult(version).protocolVersion, version)
  assert.equal(
    protocol.initializeResult("2024-11-05").protocolVersion,
    "2025-11-25"
  )
  assert.equal(
    protocol.initializeResult("2026-07-28").protocolVersion,
    "2025-11-25"
  )
  assert.equal(
    protocol.initializeResult(undefined).protocolVersion,
    "2025-11-25"
  )
  const result = protocol.initializeResult("2025-06-18")
  assert.deepEqual(result.capabilities, { tools: {} })
  assert.equal(result.serverInfo.name, "artifix")
  assert.equal(typeof result.serverInfo.version, "string")
  // initialize always selects the legacy handshake, whatever the headers say.
  const era = protocol.resolveEra(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" },
    },
    headers()
  )
  assert.equal(era.ok && era.era.era, "legacy")
})

test("legacy requests: MCP-Protocol-Version picks the version, absent means 2025-03-26, unknown is 400", () => {
  const req = { jsonrpc: "2.0", id: 1, method: "tools/list" }
  assert.deepEqual(
    protocol.resolveEra(req, headers({ "MCP-Protocol-Version": "2025-06-18" })),
    {
      ok: true,
      era: { era: "legacy", version: "2025-06-18" },
    }
  )
  assert.deepEqual(protocol.resolveEra(req, headers()), {
    ok: true,
    era: { era: "legacy", version: "2025-03-26" },
  })
  const unknown = protocol.resolveEra(
    req,
    headers({ "mcp-protocol-version": "1900-01-01" })
  )
  assert.equal(unknown.ok, false)
  assert.equal(unknown.status, 400)
  assert.equal(unknown.error.code, -32022)
  assert.deepEqual(unknown.error.data, {
    supported: ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"],
    requested: "1900-01-01",
  })
})

test("modern requests: _meta and the mirrored headers must agree", () => {
  const call = (params, map) =>
    protocol.resolveEra(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params },
      headers(map)
    )
  const good = {
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": "tools/call",
    "Mcp-Name": "get_balance",
  }
  assert.deepEqual(
    call({ name: "get_balance", arguments: {}, _meta: META() }, good),
    {
      ok: true,
      era: { era: "modern", version: "2026-07-28" },
    }
  )
  // Base64 sentinel names decode before the comparison.
  const encoded = `=?base64?${Buffer.from("get_balance").toString("base64")}?=`
  assert.equal(
    call(
      { name: "get_balance", _meta: META() },
      { ...good, "Mcp-Name": encoded }
    ).ok,
    true
  )
  const cases = [
    [
      { name: "get_balance", _meta: META() },
      { ...good, "Mcp-Name": "generate" },
      400,
      -32020,
    ],
    [
      { name: "get_balance", _meta: META() },
      { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call" },
      400,
      -32020,
    ],
    [
      { name: "get_balance", _meta: META() },
      { ...good, "Mcp-Method": "tools/list" },
      400,
      -32020,
    ],
    [
      { name: "get_balance", _meta: META() },
      { "Mcp-Method": "tools/call", "Mcp-Name": "get_balance" },
      400,
      -32020,
    ],
    [
      { name: "get_balance", _meta: META() },
      { ...good, "MCP-Protocol-Version": "2025-11-25" },
      400,
      -32020,
    ],
    [{ name: "get_balance", _meta: META("2099-01-01") }, good, 400, -32022],
    [
      {
        name: "get_balance",
        _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" },
      },
      good,
      400,
      -32602,
    ],
    [{ name: "get_balance" }, good, 400, -32602],
  ]
  for (const [params, map, status, code] of cases) {
    const result = call(params, map)
    assert.equal(result.ok, false, JSON.stringify(map))
    assert.equal(result.status, status)
    assert.equal(result.error.code, code, JSON.stringify({ params, map }))
  }
  // Modern results carry resultType and our serverInfo; legacy ones stay plain.
  assert.deepEqual(protocol.eraResult("legacy", { tools: [] }), { tools: [] })
  const modern = protocol.eraResult("modern", { tools: [] })
  assert.equal(modern.resultType, "complete")
  assert.equal(
    modern._meta["io.modelcontextprotocol/serverInfo"].name,
    "artifix"
  )
  assert.deepEqual(
    protocol.discoverResult().supportedVersions,
    protocol.SUPPORTED_VERSIONS
  )
  assert.ok(protocol.ERA_METHODS.modern.includes("server/discover"))
  assert.ok(!protocol.ERA_METHODS.modern.includes("initialize"))
})

test("Origin: absent or our own site is allowed, any other browser origin is not", () => {
  const allowed = ["https://artifix-studio.vercel.app"]
  assert.equal(protocol.isAllowedOrigin(null, allowed), true)
  assert.equal(
    protocol.isAllowedOrigin("https://artifix-studio.vercel.app", allowed),
    true
  )
  assert.equal(
    protocol.isAllowedOrigin("https://artifix-studio.vercel.app/", allowed),
    true
  )
  assert.equal(protocol.isAllowedOrigin("https://evil.example", allowed), false)
  assert.equal(
    protocol.isAllowedOrigin("http://artifix-studio.vercel.app", allowed),
    false
  )
  assert.equal(protocol.isAllowedOrigin("null", allowed), false)
})

test("tools/list: six tools with names, descriptions and object input schemas, in a fixed order", () => {
  assert.deepEqual(
    defs.TOOLS.map((tool) => tool.name),
    [
      "list_models",
      "estimate_cost",
      "generate",
      "get_generation",
      "list_generations",
      "get_balance",
    ]
  )
  for (const tool of defs.TOOLS) {
    assert.match(tool.name, /^[a-z_]{1,128}$/)
    assert.ok(tool.description.length > 40, tool.name)
    assert.equal(tool.inputSchema.type, "object")
    assert.equal(tool.inputSchema.additionalProperties, false)
    for (const key of tool.inputSchema.required ?? [])
      assert.ok(key in tool.inputSchema.properties, `${tool.name}.${key}`)
    assert.ok(defs.isToolName(tool.name))
    assert.equal(typeof tool.annotations.readOnlyHint, "boolean")
  }
  assert.equal(
    defs.TOOLS.find((tool) => tool.name === "generate").annotations
      .readOnlyHint,
    false
  )
  assert.equal(defs.isToolName("rm_rf"), false)
  assert.equal(defs.isToolName("toString"), false)
  // The argument schemas match the JSON Schemas.
  assert.equal(
    defs.TOOL_ARGS.generate.safeParse({ model: "z", prompt: "p" }).success,
    true
  )
  assert.equal(defs.TOOL_ARGS.generate.safeParse({ model: "z" }).success, false)
  assert.equal(
    defs.TOOL_ARGS.generate.safeParse({ model: "z", prompt: "p", extra: 1 })
      .success,
    false
  )
  assert.equal(
    defs.TOOL_ARGS.list_generations.safeParse({ limit: 21 }).success,
    false
  )
  assert.equal(
    defs.TOOL_ARGS.list_models.safeParse({ surface: "3d" }).success,
    false
  )
})

test("API keys: afx_ + 43 base64url characters, SHA-256 hash, 12-character visible prefix", () => {
  const a = keys.generateApiKey()
  const b = keys.generateApiKey()
  assert.match(a.key, /^afx_[A-Za-z0-9_-]{43}$/)
  assert.notEqual(a.key, b.key)
  assert.equal(a.hash, createHash("sha256").update(a.key).digest("hex"))
  assert.equal(a.hash, keys.hashApiKey(a.key))
  assert.match(a.hash, /^[0-9a-f]{64}$/)
  assert.equal(a.prefix, a.key.slice(0, 12))
  assert.ok(a.key.startsWith(a.prefix))
  assert.equal(keys.isApiKeyFormat(a.key), true)
  assert.equal(keys.isApiKeyFormat(`${a.key}x`), false)
  assert.equal(keys.isApiKeyFormat("sk_live_abc"), false)
  assert.equal(keys.bearerKey(`Bearer ${a.key}`), a.key)
  assert.equal(keys.bearerKey(`bearer   ${a.key} `), a.key)
  assert.equal(keys.bearerKey(a.key), null)
  assert.equal(keys.bearerKey(`Basic ${a.key}`), null)
  assert.equal(keys.bearerKey("Bearer afx_short"), null)
  assert.equal(keys.bearerKey(null), null)
})

test("key names and caps are validated", () => {
  assert.deepEqual(rules.validateKeyName("  Claude   Code "), {
    ok: true,
    value: "Claude Code",
  })
  assert.equal(rules.validateKeyName("").ok, false)
  assert.equal(rules.validateKeyName("x".repeat(41)).ok, false)
  assert.equal(rules.validateKeyName(5).ok, false)
  assert.equal(rules.validateKeyName("a\u0000b").ok, false)
  assert.deepEqual(rules.validateMonthlyCap(null), { ok: true, value: null })
  assert.deepEqual(rules.validateMonthlyCap(""), { ok: true, value: null })
  assert.deepEqual(rules.validateMonthlyCap("250"), { ok: true, value: 250 })
  assert.deepEqual(rules.validateMonthlyCap(1), { ok: true, value: 1 })
  for (const bad of [0, -5, 1.5, "1e3", "abc", 1_000_001, Number.NaN])
    assert.equal(rules.validateMonthlyCap(bad).ok, false, String(bad))
})

test("cap arithmetic: no cap always fits, free runs fit, the run must fit what is left", () => {
  assert.deepEqual(rules.checkMonthlyCap(null, 10_000, 500), {
    ok: true,
    remaining: null,
  })
  assert.deepEqual(rules.checkMonthlyCap(100, 0, 100), {
    ok: true,
    remaining: 100,
  })
  assert.deepEqual(rules.checkMonthlyCap(100, 97, 3), {
    ok: true,
    remaining: 3,
  })
  assert.deepEqual(rules.checkMonthlyCap(100, 98, 3), {
    ok: false,
    remaining: 2,
  })
  assert.deepEqual(rules.checkMonthlyCap(100, 150, 1), {
    ok: false,
    remaining: 0,
  })
  assert.deepEqual(rules.checkMonthlyCap(100, 150, 0), {
    ok: true,
    remaining: 0,
  })
  assert.deepEqual(
    rules.monthStart(new Date("2026-10-27T23:59:59Z")).toISOString(),
    "2026-10-01T00:00:00.000Z"
  )
  assert.equal(
    rules.monthStart(new Date("2026-01-01T00:00:00Z")).toISOString(),
    "2026-01-01T00:00:00.000Z"
  )
  assert.match(
    rules.capReachedMessage(100, 0),
    /reached its monthly cap of 100/
  )
  assert.match(rules.capReachedMessage(100, 2), /only 2 remain/)
})

test("the text-only catalog: prompt-only workflows, catalog settings only, media models refused", () => {
  const byId = (id) => MODELS.find((entry) => entry.id === id)
  const zImage = byId("z-image-turbo")
  assert.ok(models.supportsTextOnly(zImage))
  const settings = models.textSettings(zImage)
  for (const setting of settings) {
    assert.ok(models.textSettingKeys(zImage).has(setting.key), setting.key)
    if (setting.type === "enum" && setting.default !== undefined)
      assert.ok(
        setting.values.map(String).includes(String(setting.default)),
        setting.key
      )
  }
  const plane = models.textPlane(zImage, "A red fox", { aspectRatio: "1:1" })
  assert.equal(plane.ok, true)
  assert.deepEqual(plane.plane.media, {})
  assert.equal(plane.plane.model, "z-image-turbo")
  const unknown = models.textPlane(zImage, "A red fox", { colour: "red" })
  assert.equal(unknown.ok, false)
  assert.match(unknown.error, /no setting "colour"/)
  // An edit-only model needs media this connection cannot send.
  const edit = MODELS.find((entry) => !models.supportsTextOnly(entry))
  assert.ok(edit, "some model needs media")
  assert.match(
    models.textPlane(edit, "x", {}).error,
    /needs an image, video or audio input/
  )
  // A tier whose other value needs a start frame is routed to the text one.
  const kling = byId("kling-2.5")
  if (kling) {
    const routed = models.textPlane(kling, "Waves", {})
    assert.equal(routed.ok, true)
    assert.ok(models.isTextWorkflow(kling, routed.workflow))
    assert.ok(!models.textSettings(kling).some((s) => s.key === "tier"))
  }
  // Every offered model routes its defaults to a text workflow.
  for (const entry of MODELS.filter((e) => models.supportsTextOnly(e))) {
    const result = models.textPlane(entry, "A test prompt", {})
    assert.equal(result.ok, true, `${entry.id}: ${result.error}`)
    assert.ok(models.isTextWorkflow(entry, result.workflow), entry.id)
  }
})
