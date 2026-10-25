/**
 * The endpoint registry of the mock Higgsfield API: every endpointId of
 * docs/higgsfield-model-schemas.json and docs/console-model-schemas.json
 * (docs records win on a duplicate id), its complete JSON schema compiled
 * with ajv (allErrors), its output kind and whether it batches. Validation
 * errors are reported as FastAPI-style `detail` items ({ type, loc, msg,
 * input, ctx? }), the shape the TypeScript SDK types for 422 responses.
 */
import { readFileSync } from "node:fs"
import { Ajv } from "ajv"
import { Ajv2020 } from "ajv/dist/2020.js"

const ROOT = new URL("../../", import.meta.url)
const SCHEMA_FILES = [
  { path: "docs/higgsfield-model-schemas.json", origin: "docs" },
  { path: "docs/console-model-schemas.json", origin: "console" },
]

// Same formats as tests/catalog-harness.mjs, so the mock and the catalog
// tests agree on what a valid body is.
const FORMATS = {
  uri: /^[a-z][a-z0-9+.-]*:[^\s]*$/i,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
}
const AJV_OPTIONS = {
  allErrors: true,
  strict: false,
  logger: false,
  formats: FORMATS,
}

function outputKindOf(record) {
  if (record.outputType === "video" || record.outputType === "image")
    return record.outputType
  const text =
    typeof record.response === "string"
      ? record.response
      : JSON.stringify(record.response ?? "")
  if (/"video"\s*:/.test(text)) return "video"
  if (/"images"\s*:/.test(text)) return "image"
  return /video/.test(record.endpointId) ? "video" : "image"
}

/** Loads both schema files into Map<endpointId, Endpoint>. */
export function loadEndpoints() {
  const ajv07 = new Ajv(AJV_OPTIONS)
  const ajv2020 = new Ajv2020(AJV_OPTIONS)
  const endpoints = new Map()
  for (const file of SCHEMA_FILES) {
    const json = JSON.parse(readFileSync(new URL(file.path, ROOT), "utf8"))
    for (const record of json.records) {
      // Soul ID training (v1/custom-references) has no endpointId: out of scope.
      if (
        !record.endpointId ||
        !record.schema ||
        endpoints.has(record.endpointId)
      )
        continue
      const text = JSON.stringify(record.schema)
      const use2020 =
        /2020-12|2019-09/.test(record.schema.$schema ?? "") ||
        text.includes('"$defs"') ||
        text.includes('"prefixItems"')
      const properties = record.schema.properties ?? {}
      endpoints.set(record.endpointId, {
        id: record.endpointId,
        origin: file.origin,
        title: record.title,
        family: record.family,
        schema: record.schema,
        properties,
        validate: (use2020 ? ajv2020 : ajv07).compile(record.schema),
        kind: outputKindOf(record),
        batched: Object.hasOwn(properties, "batch_size"),
        // Ads Studio documents images[].index plus errors[] on its status.
        reportsErrors: record.family === "ads-studio",
      })
    }
  }
  return endpoints
}

/** A body field, falling back to the schema default. */
export function effective(endpoint, body, field) {
  if (body && Object.hasOwn(body, field) && body[field] !== null)
    return body[field]
  return endpoint.properties[field]?.default
}

function pointerToLoc(instancePath) {
  if (!instancePath) return []
  return instancePath
    .split("/")
    .slice(1)
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"))
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part))
}

function valueAt(body, loc) {
  let value = body
  for (const key of loc) {
    if (value === null || typeof value !== "object") return undefined
    value = value[key]
  }
  return value
}

const TYPE_ERRORS = {
  string: ["string_type", "Input should be a valid string"],
  integer: ["int_type", "Input should be a valid integer"],
  number: ["float_type", "Input should be a valid number"],
  boolean: ["bool_type", "Input should be a valid boolean"],
  array: ["list_type", "Input should be a valid list"],
  object: ["dict_type", "Input should be a valid dictionary"],
  null: ["none_required", "Input should be None"],
}

const quote = (value) =>
  typeof value === "string" ? `'${value}'` : JSON.stringify(value)

function toDetail(error, body) {
  const loc = ["body", ...pointerToLoc(error.instancePath)]
  const input = valueAt(body, loc.slice(1))
  const p = error.params ?? {}
  switch (error.keyword) {
    case "required":
      return {
        type: "missing",
        loc: [...loc, p.missingProperty],
        msg: "Field required",
        input,
      }
    case "additionalProperties":
      return {
        type: "extra_forbidden",
        loc: [...loc, p.additionalProperty],
        msg: "Extra inputs are not permitted",
        input: input?.[p.additionalProperty],
      }
    case "type": {
      const first = String(p.type).split(",")[0]
      const [type, msg] = TYPE_ERRORS[first] ?? [
        "type_error",
        `Input should be of type ${p.type}`,
      ]
      return { type, loc, msg, input }
    }
    case "enum": {
      const options = p.allowedValues.map(quote)
      const list =
        options.length > 1
          ? `${options.slice(0, -1).join(", ")} or ${options.at(-1)}`
          : options.join("")
      return {
        type: "enum",
        loc,
        msg: `Input should be ${list}`,
        input,
        ctx: { expected: list },
      }
    }
    case "const":
      return {
        type: "literal_error",
        loc,
        msg: `Input should be ${quote(p.allowedValue)}`,
        input,
        ctx: { expected: quote(p.allowedValue) },
      }
    case "minimum":
    case "exclusiveMinimum":
    case "maximum":
    case "exclusiveMaximum": {
      const [type, words] = {
        minimum: ["greater_than_equal", "greater than or equal to"],
        exclusiveMinimum: ["greater_than", "greater than"],
        maximum: ["less_than_equal", "less than or equal to"],
        exclusiveMaximum: ["less_than", "less than"],
      }[error.keyword]
      const key = {
        greater_than_equal: "ge",
        greater_than: "gt",
        less_than_equal: "le",
        less_than: "lt",
      }[type]
      return {
        type,
        loc,
        msg: `Input should be ${words} ${p.limit}`,
        input,
        ctx: { [key]: p.limit },
      }
    }
    case "minLength":
      return {
        type: "string_too_short",
        loc,
        msg: `String should have at least ${p.limit} character${p.limit === 1 ? "" : "s"}`,
        input,
        ctx: { min_length: p.limit },
      }
    case "maxLength":
      return {
        type: "string_too_long",
        loc,
        msg: `String should have at most ${p.limit} characters`,
        input,
        ctx: { max_length: p.limit },
      }
    case "pattern":
      return {
        type: "string_pattern_mismatch",
        loc,
        msg: `String should match pattern '${p.pattern}'`,
        input,
        ctx: { pattern: p.pattern },
      }
    case "minItems":
      return {
        type: "too_short",
        loc,
        msg: `List should have at least ${p.limit} item${p.limit === 1 ? "" : "s"} after validation`,
        input,
        ctx: { min_length: p.limit },
      }
    case "maxItems":
      return {
        type: "too_long",
        loc,
        msg: `List should have at most ${p.limit} items after validation`,
        input,
        ctx: { max_length: p.limit },
      }
    case "format":
      return p.format === "uuid"
        ? {
            type: "uuid_parsing",
            loc,
            msg: "Input should be a valid UUID",
            input,
          }
        : {
            type: "url_parsing",
            loc,
            msg: `Input should be a valid ${p.format}`,
            input,
          }
    default:
      return {
        type: "value_error",
        loc,
        msg: `Value error, ${error.message}`,
        input,
      }
  }
}

/**
 * Validates a submit/estimate body. Returns null when valid, else the list
 * for `{ detail: [...] }`. `if` wrapper errors are dropped (their branch
 * errors are reported), duplicates are removed.
 */
export function validateBody(endpoint, body) {
  if (body === undefined)
    return [
      { type: "missing", loc: ["body"], msg: "Field required", input: null },
    ]
  if (endpoint.validate(body)) return null
  const seen = new Set()
  const details = []
  for (const error of endpoint.validate.errors ?? []) {
    if (error.keyword === "if") continue
    const detail = toDetail(error, body)
    const key = JSON.stringify([detail.type, detail.loc])
    if (seen.has(key)) continue
    seen.add(key)
    details.push(detail)
  }
  return details.length
    ? details
    : [
        {
          type: "value_error",
          loc: ["body"],
          msg: "Value error, invalid request body",
          input: body,
        },
      ]
}
