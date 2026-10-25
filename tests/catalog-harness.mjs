// Schema harness for catalog entries (decisions 5.6, brief §4 Validation).
// Family tests import it:
//
//   import { checkEntry, samplePlanes, assertValidRequest } from "./catalog-harness.mjs"
//   const { default: models } = await import("../generation/catalog/models/<file>.ts")
//   for (const entry of models) {
//     test(`${entry.id} matches its schemas`, () => checkEntry(entry))
//     for (const sample of samplePlanes(entry))
//       test(`${entry.id} ${sample.name}`, () => assertValidRequest(entry, sample.plane, { workflow: sample.workflow }))
//   }
//
// Importing this module registers the TypeScript resolver the tests use.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"
import { Ajv } from "ajv"
import { Ajv2020 } from "ajv/dist/2020.js"

const ROOT = new URL("../", import.meta.url)

let hooked = false
/** Resolves extensionless `./x` and `@/x` imports to TypeScript files, as Next does. */
export function registerTsResolver() {
  if (hooked) return
  hooked = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const target = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), ROOT).href
        : specifier
      try {
        return nextResolve(target, context)
      } catch (error) {
        // next/server is CommonJS without an exports map: Node needs the extension.
        if (error.code === "ERR_MODULE_NOT_FOUND" && target.startsWith("next/"))
          return nextResolve(`${target}.js`, context)
        if (!target.startsWith(".") && !target.startsWith("file:")) throw error
        if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT")
          return nextResolve(`${target}/index.ts`, context)
        if (error.code === "ERR_MODULE_NOT_FOUND")
          return nextResolve(`${target}.ts`, context)
        throw error
      }
    },
  })
}
registerTsResolver()

const { resolvePlaneFor, toPlatform } = await import(
  "../generation/to-platform.ts"
)
const { MODELS } = await import("../generation/catalog/index.ts")
const { resolveWorkflow } = await import("../generation/catalog/mappers.ts")
const { effectiveSettings, isHiddenField, rangeIsInteger } = await import(
  "../generation/catalog/parse-settings.ts"
)
const { ROLE_KIND, MEDIA_ROLES } = await import(
  "../generation/catalog/media-inputs.ts"
)
const { NONE } = await import("../generation/catalog/types.ts")

function readJson(path) {
  return JSON.parse(readFileSync(fileURLToPath(new URL(path, ROOT)), "utf8"))
}

export const DOCS_SCHEMAS = readJson("docs/higgsfield-model-schemas.json")
export const CONSOLE_SCHEMAS = readJson("docs/console-model-schemas.json")
/** Direct providers (decision 13.33): one record per catalog workflow path. */
export const PROVIDER_SCHEMAS = readJson("docs/provider-model-schemas.json")
const PROVIDER_RECORDS = new Map(PROVIDER_SCHEMAS.records.map((record) => [record.endpointId, record]))

/** The provider record of a workflow path, or undefined. */
export function providerRecord(path) {
  return PROVIDER_RECORDS.get(path)
}

/** True for an entry served by a direct provider instead of Higgsfield. */
export function isProviderEntry(entry) {
  return entry.platform !== undefined && entry.platform !== "higgsfield"
}

const RECORDS = new Map()
for (const record of DOCS_SCHEMAS.records)
  if (record.endpointId && record.schema)
    RECORDS.set(record.endpointId, { ...record, origin: "docs" })
for (const record of CONSOLE_SCHEMAS.records)
  if (!RECORDS.has(record.endpointId))
    RECORDS.set(record.endpointId, { ...record, origin: "console" })

/** Every endpoint id with a complete schema (docs first, then console). */
export function knownEndpointIds() {
  return new Set(RECORDS.keys())
}

/** The docs or console record of an endpoint, or undefined. */
export function schemaRecord(path) {
  return RECORDS.get(path)
}

const FORMATS = {
  uri: /^[a-z][a-z0-9+.-]*:[^\s]*$/i,
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
}
const options = { allErrors: true, strict: false, logger: false, formats: FORMATS }
const ajv07 = new Ajv(options)
const ajv2020 = new Ajv2020(options)
const validators = new Map()

/** The compiled validator of an endpoint's complete schema (draft by `$schema`). */
export function validatorFor(path) {
  if (validators.has(path)) return validators.get(path)
  const record = RECORDS.get(path) ?? PROVIDER_RECORDS.get(path)
  if (!record) return undefined
  const text = JSON.stringify(record.schema)
  const use2020 =
    /2020-12|2019-09/.test(record.schema.$schema ?? "") ||
    text.includes('"$defs"') ||
    text.includes('"prefixItems"')
  const validate = (use2020 ? ajv2020 : ajv07).compile(record.schema)
  validators.set(path, validate)
  return validate
}

const isCatalog = (entry) => entry.status !== undefined

/** Every workflow (REST path) an entry can produce. */
export function enumerateWorkflows(entry) {
  if (!isCatalog(entry)) {
    const paths = Object.values(entry.paths ?? {})
    return paths.map((path) => ({ id: path, path }))
  }
  return entry.workflows.map((w) => ({
    id: w.id,
    path: w.path,
    ...(w.mode ? { mode: w.mode } : {}),
    ...(w.when ? { when: w.when } : {}),
  }))
}

const EXT = { image: "png", video: "mp4", audio: "wav" }
function mediaItems(role, count, workflowSpec) {
  const kind = ROLE_KIND[role]
  const ext = workflowSpec?.formats?.[0] ?? EXT[kind]
  return Array.from({ length: count }, (_, n) => ({
    id: `${role}-${n}`,
    role,
    kind,
    url: `https://cdn.example.com/samples/${role}-${n}.${ext}`,
  }))
}

function roleMax(spec) {
  return spec.single ? 1 : spec.max
}

/** Fits counts to `maxTotal` by trimming the largest optional roles first. */
function fitTotal(counts, workflow) {
  const out = { ...counts }
  if (workflow.maxTotal === undefined) return out
  const required = new Set(workflow.requiredRoles ?? [])
  let total = Object.values(out).reduce((a, b) => a + b, 0)
  while (total > workflow.maxTotal) {
    const role = Object.keys(out)
      .filter((r) => out[r] > (required.has(r) ? 1 : 0))
      .sort((a, b) => out[b] - out[a])[0]
    if (!role) break
    out[role] -= 1
    total -= 1
  }
  return out
}

function minimalCounts(workflow) {
  const counts = {}
  for (const role of workflow.requiredRoles ?? []) counts[role] = 1
  if (
    workflow.requireAnyOf?.length &&
    !workflow.requireAnyOf.some((role) => counts[role])
  )
    counts[workflow.requireAnyOf[0]] = 1
  return counts
}

function buildMedia(workflow, counts) {
  const media = {}
  for (const role of MEDIA_ROLES) {
    const n = counts[role] ?? 0
    if (n > 0) media[role] = mediaItems(role, n, workflow.media[role])
  }
  return media
}

function samplePrompt(rule, long = false) {
  if (!rule) return ""
  const base = "A slow dolly shot of a lighthouse at dawn, waves below"
  if (long && rule.maxLength) return "a".repeat(rule.maxLength)
  let text = base
  if (rule.minLength && text.length < rule.minLength)
    text = text.padEnd(rule.minLength, ".")
  if (rule.maxLength && text.length > rule.maxLength)
    text = text.slice(0, rule.maxLength)
  return text
}

/** One value per variant index, cycling through every enum value and both range ends. */
function variantValue(field, i) {
  switch (field.type) {
    case "enum":
      return field.values[i % field.values.length]
    case "range":
      return i % 2 === 0 ? field.min : field.max
    case "boolean":
      return i % 2 === 0 ? !field.default : field.default
    case "seed":
      return i % 2 === 0 ? Math.max(field.min, 1) : field.max
    case "text": {
      const length = field.maxLength ?? 64
      return i % 2 === 0
        ? "sample".padEnd(field.minLength ?? 1, "x")
        : "x".repeat(length)
    }
    case "lookup":
      return field.format === "uuid"
        ? "00000000-0000-4000-8000-000000000000"
        : undefined
    case "shots": {
      // One short shot, else every shot at its longest prompt and duration.
      const count = i % 2 === 0 ? field.minShots : field.maxShots
      return JSON.stringify(
        Array.from({ length: count }, (_, n) => ({
          prompt: i % 2 === 0 ? `Shot ${n + 1}` : "s".repeat(field.promptMaxLength),
          duration: i % 2 === 0 ? field.minDuration : field.maxDuration,
        }))
      )
    }
    case "palette":
      return i % 2 === 0
        ? "#1a2b3c"
        : Array.from({ length: field.maxColors }, (_, n) => `#${String(n).repeat(6)}`).join(",")
    case "color":
      return i % 2 === 0 ? "#000000" : "#ffffff"
  }
}

/**
 * Minimal and maximal valid planes for every workflow, built from the entry's
 * own settings and roles: defaults, every enum value at least once, range
 * min and max, each media role at its max count, all roles at max (within
 * `maxTotal`) and the longest prompt. `adjust(plane, workflow)` may fix or
 * drop (return null) a plane that breaks a cross-field rule.
 */
export function samplePlanes(entry, { adjust } = {}) {
  assert.ok(isCatalog(entry), `${entry.id} is not a contract entry`)
  const out = []
  for (const workflow of entry.workflows) {
    const fields = effectiveSettings(entry, workflow)
    const when = { ...(workflow.when ?? {}) }
    // Required text, seed and lookup fields have no default, so every plane
    // carries a valid value for them (a minimal plane is still a valid one);
    // the settings variants still vary them.
    const required = {}
    for (const [key, field] of Object.entries(fields))
      if (
        field.required &&
        !(key in when) &&
        ["text", "seed", "lookup"].includes(field.type)
      ) {
        // A required lookup without a uuid format (an ElevenLabs voice id)
        // gets a plain alphanumeric sample.
        const value = variantValue(field, 0) ?? (field.type === "lookup" ? "sampleLookupId1" : undefined)
        if (value !== undefined) required[key] = value
      }
    const base = (name, counts, settings, prompt) => ({
      name: `${workflow.id}: ${name}`,
      workflow: workflow.id,
      plane: {
        model: entry.id,
        ...(workflow.mode ? { inputMode: workflow.mode } : {}),
        prompt: { text: prompt },
        media: buildMedia(workflow, fitTotal(counts, workflow)),
        settings: { ...required, ...settings, ...when },
      },
    })
    const minimal = minimalCounts(workflow)
    const prompt = samplePrompt(workflow.prompt)
    const planes = [
      base(
        "minimal",
        minimal,
        {},
        workflow.prompt?.required ? prompt : ""
      ),
      base("defaults with prompt", minimal, {}, prompt),
    ]
    if (workflow.prompt?.maxLength)
      planes.push(
        base("longest prompt", minimal, {}, samplePrompt(workflow.prompt, true))
      )
    for (const [role, spec] of Object.entries(workflow.media))
      planes.push(
        base(`${role} at max`, { ...minimal, [role]: roleMax(spec) }, {}, prompt)
      )
    const all = { ...minimal }
    for (const [role, spec] of Object.entries(workflow.media))
      all[role] = roleMax(spec)
    if (Object.keys(workflow.media).length > 1)
      planes.push(base("all media at max", all, {}, prompt))
    const variable = Object.entries(fields).filter(
      ([key, field]) => !(key in when) && !isHiddenField(field)
    )
    const variants = Math.max(
      2,
      ...variable.map(([, f]) => (f.type === "enum" ? f.values.length : 2))
    )
    for (let i = 0; i < variants; i++) {
      const settings = {}
      for (const [key, field] of variable) {
        const value = variantValue(field, i)
        if (value !== undefined) settings[key] = value
      }
      planes.push(base(`settings variant ${i + 1}`, minimal, settings, prompt))
    }
    for (const sample of planes) {
      const plane = adjust ? adjust(sample.plane, workflow) : sample.plane
      if (plane) out.push({ ...sample, plane })
    }
  }
  return out
}

function allUrls(plane) {
  return Object.values(plane.media).flatMap((items) =>
    (items ?? []).map((item) => item.url)
  )
}

function bodyUrls(body) {
  const found = []
  for (const value of Object.values(body)) {
    if (typeof value === "string" && /^https?:\/\//.test(value))
      found.push(value)
    if (Array.isArray(value))
      for (const item of value)
        if (typeof item === "string" && /^https?:\/\//.test(item))
          found.push(item)
  }
  return found
}

function formatErrors(errors) {
  return (errors ?? [])
    .map((e) => `${e.instancePath || "(body)"} ${e.message} ${JSON.stringify(e.params)}`)
    .join("\n  ")
}

/**
 * Runs the plane through the entry's pipeline and checks the request against
 * the endpoint's complete schema: a known path, an ajv-valid body, no field
 * the schema does not declare (decision 4.1, also where additionalProperties
 * is true), every attached URL sent, required media present and the prompt
 * rules kept. Returns the request.
 */
export function assertValidRequest(entry, plane, { workflow: expected } = {}) {
  if (isProviderEntry(entry)) return assertValidProviderRequest(entry, plane, { workflow: expected })
  const resolved = resolvePlaneFor(entry, plane)
  const { request } = resolved
  const label = `${entry.id} → ${request.path}`
  // An installed public entry gives the same request through toPlatform (getModel).
  if (MODELS.some((m) => m.id === entry.id))
    assert.deepEqual(toPlatform(plane), request, `${label}: toPlatform differs`)
  if (isCatalog(entry)) {
    assert.equal(request.path, resolved.workflow.path, label)
    if (expected)
      assert.equal(
        resolved.workflow.id,
        expected,
        `${entry.id}: the sample for "${expected}" routed to "${resolved.workflow.id}". Reorder the workflows or add requiredRoles.`
      )
  }
  if (entry.status === "template-only") return request

  const record = RECORDS.get(request.path)
  assert.ok(record, `${label}: path is not a docs or console endpoint id`)
  if (entry.status === "live")
    assert.equal(record.origin, "docs", `${label}: live entries use docs endpoints`)
  const validate = validatorFor(request.path)
  assert.ok(
    validate(request.body),
    `${label}: body fails the schema\n  ${formatErrors(validate.errors)}\n  body: ${JSON.stringify(request.body)}`
  )
  const declared = new Set(Object.keys(record.schema.properties ?? {}))
  for (const key of Object.keys(request.body))
    assert.ok(declared.has(key), `${label}: sends undeclared field "${key}"`)

  const sent = new Set(bodyUrls(request.body))
  for (const url of allUrls(plane))
    assert.ok(sent.has(url), `${label}: attachment ${url} was not sent`)

  if (isCatalog(entry)) {
    const workflow = resolved.workflow
    for (const role of workflow.requiredRoles ?? []) {
      const field = workflow.media[role].field
      assert.ok(request.body[field] !== undefined, `${label}: required ${role} missing`)
    }
    const field = workflow.prompt?.field ?? "prompt"
    const text = plane.prompt.text.trim()
    if (!workflow.prompt) assert.ok(!(field in request.body), `${label}: prompt sent to a prompt-less endpoint`)
    else if (!text) assert.ok(!(field in request.body), `${label}: blank prompt sent`)
    else {
      assert.equal(request.body[field], text, `${label}: prompt not sent as typed`)
      if (workflow.prompt.maxLength)
        assert.ok(text.length <= workflow.prompt.maxLength, `${label}: prompt over its limit`)
    }
    if (workflow.prompt?.required)
      assert.ok(String(request.body[field] ?? "").trim(), `${label}: prompt required`)
  }
  return request
}

function propertyOf(record, field) {
  return record.schema.properties?.[field]
}

function enumOf(prop) {
  if (!prop) return undefined
  if (Array.isArray(prop.enum)) return prop.enum
  for (const key of ["anyOf", "oneOf"])
    if (Array.isArray(prop[key])) {
      const values = prop[key].flatMap((p) => (Array.isArray(p.enum) ? p.enum : p.const !== undefined ? [p.const] : []))
      if (values.length) return values
    }
  return undefined
}

function typesOf(prop) {
  if (!prop) return []
  if (Array.isArray(prop.type)) return prop.type
  if (prop.type) return [prop.type]
  return ["anyOf", "oneOf"].flatMap((k) => (prop[k] ?? []).flatMap((p) => typesOf(p)))
}

/**
 * Static checks of one entry against the schemas: metadata, sources, routing
 * declarations, and every media and setting field against the endpoint's
 * property (field exists, kind, counts, enum values, ranges, defaults,
 * required fields covered). Throws an AssertionError naming the problem.
 */
export function checkEntry(entry) {
  assert.ok(isCatalog(entry), `${entry.id}: not converted to the contract (no status)`)
  if (isProviderEntry(entry)) return checkProviderEntry(entry)
  const id = entry.id
  for (const key of ["id", "label", "provider", "description", "bestFor", "family"])
    assert.ok(typeof entry[key] === "string" && entry[key].trim(), `${id}: ${key} is required`)
  assert.ok(["image", "video", "audio"].includes(entry.surface), `${id}: surface`)
  assert.ok(["live", "console", "template-only"].includes(entry.status), `${id}: status`)
  assert.ok(Array.isArray(entry.sources) && entry.sources.length >= 1, `${id}: at least one source`)
  for (const source of entry.sources) {
    assert.ok(["docs", "console", "template"].includes(source.kind), `${id}: source kind`)
    assert.match(source.url, /^https:\/\//, `${id}: source url`)
  }
  const sourceUrls = new Set(entry.sources.map((s) => s.url))
  assert.ok(entry.tabs.length >= 1, `${id}: tabs`)
  for (const tab of entry.tabs) assert.ok(["create", "edit", "motion"].includes(tab), `${id}: tab ${tab}`)
  if (entry.surface === "image") assert.ok(!entry.tabs.includes("motion"), `${id}: Image has no Motion tab`)
  assert.ok(
    ["GENERAL", "CINEMATIC", "FAST", "EDIT", "MOTION", "DESIGN", "PORTRAIT", "MARKETING", "CHARACTER"].includes(entry.category),
    `${id}: category`
  )
  for (const badge of entry.badges ?? []) assert.ok(["NEW", "TOP", "FAST", "4K", "AUDIO"].includes(badge), `${id}: badge ${badge}`)
  assert.equal(new Set(entry.badges ?? []).size, (entry.badges ?? []).length, `${id}: duplicate badges`)
  assert.notEqual(entry.icon, "higgsfield", `${id}: no Higgsfield mark (brief §1d)`)
  if (entry.status === "template-only") assert.ok(entry.sources.some((s) => s.kind === "template"), `${id}: template source`)

  const ids = entry.workflows.map((w) => w.id)
  assert.equal(new Set(ids).size, ids.length, `${id}: workflow ids are unique`)
  const modes = new Set((entry.mediaModes ?? []).map((m) => m.id))
  for (const mode of entry.mediaModes ?? []) {
    assert.ok(entry.workflows.some((w) => w.mode === mode.id), `${id}: mode ${mode.id} has no workflow`)
    if (mode.tab) assert.ok(entry.tabs.includes(mode.tab), `${id}: mode ${mode.id} tab`)
  }

  for (const [key, field] of Object.entries(entry.settings)) checkField(id, key, field)

  for (const workflow of entry.workflows) {
    const w = `${id}/${workflow.id}`
    if (modes.size) assert.ok(modes.has(workflow.mode), `${w}: needs a mode of ${[...modes]}`)
    else assert.equal(workflow.mode, undefined, `${w}: entry has no modes`)
    for (const [key, field] of Object.entries(workflow.settings ?? {})) checkField(w, key, field)
    for (const [key, value] of Object.entries(workflow.when ?? {})) {
      const field = workflow.settings?.[key] ?? entry.settings[key]
      assert.ok(field?.type === "enum" && field.values.includes(value), `${w}: when.${key}=${value} is not an enum value`)
      assert.ok(!(key in workflow.params), `${w}: ${key} selects the workflow and is never sent`)
    }
    for (const role of workflow.requiredRoles ?? []) assert.ok(workflow.media[role], `${w}: required ${role} not in media`)
    for (const role of workflow.requireAnyOf ?? []) assert.ok(workflow.media[role], `${w}: requireAnyOf ${role} not in media`)
    if (workflow.media.end) assert.ok(workflow.requiredRoles?.includes("start"), `${w}: an end frame needs a required start frame (rule 8)`)

    if (entry.status === "template-only") continue
    const record = RECORDS.get(workflow.path)
    assert.ok(record, `${w}: ${workflow.path} is not a docs or console endpoint id`)
    if (entry.status === "live") {
      assert.equal(record.origin, "docs", `${w}: live entries use docs endpoints`)
      assert.ok(sourceUrls.has(record.docsUrl), `${w}: sources must include ${record.docsUrl}`)
    } else if (entry.status === "console") {
      assert.ok(sourceUrls.has(record.docsUrl), `${w}: sources must include ${record.docsUrl}`)
    }
    validatorFor(workflow.path)

    for (const [role, spec] of Object.entries(workflow.media)) {
      const prop = propertyOf(record, spec.field)
      assert.ok(prop, `${w}: media field ${spec.field} is not in the schema`)
      const types = typesOf(prop)
      if (spec.single) {
        assert.ok(types.includes("string"), `${w}: ${spec.field} is not a string field`)
        assert.ok(spec.max === 1, `${w}: single fields have max 1`)
      } else {
        assert.ok(types.includes("array"), `${w}: ${spec.field} is not an array field`)
        assert.ok(Number.isInteger(spec.max) && spec.max >= 1, `${w}: ${role} max`)
        const maxItems = prop.maxItems ?? (prop.anyOf ?? prop.oneOf ?? []).find((p) => p.maxItems)?.maxItems
        if (maxItems !== undefined) assert.ok(spec.max <= maxItems, `${w}: ${role} max ${spec.max} > schema maxItems ${maxItems}`)
      }
    }

    const fields = effectiveSettings(entry, workflow)
    const sentKeys = new Set(Object.keys(workflow.params))
    for (const key of Object.keys(fields)) {
      // A custom body declares what it reads in `uses`.
      const used = sentKeys.has(key) || workflow.when?.[key] !== undefined || workflow.uses?.includes(key)
      assert.ok(used, `${w}: setting ${key} applies but is never sent or used (inert control)`)
    }
    for (const [key, apiField] of Object.entries(workflow.params)) {
      const field = fields[key]
      assert.ok(field, `${w}: params.${key} has no setting`)
      const prop = propertyOf(record, apiField)
      assert.ok(prop, `${w}: ${apiField} is not in the schema`)
      checkFieldAgainstSchema(`${w}: ${key}→${apiField}`, field, prop)
    }
    for (const [apiField, value] of Object.entries(workflow.fixed ?? {})) {
      const prop = propertyOf(record, apiField)
      assert.ok(prop, `${w}: fixed ${apiField} is not in the schema`)
      const values = enumOf(prop)
      if (values) assert.ok(values.includes(value), `${w}: fixed ${apiField}=${value} not documented`)
    }

    const promptField = workflow.prompt?.field ?? "prompt"
    if (workflow.prompt) {
      const prop = propertyOf(record, promptField)
      assert.ok(prop, `${w}: prompt field ${promptField} is not in the schema`)
      if (prop.maxLength !== undefined)
        assert.ok(workflow.prompt.maxLength !== undefined && workflow.prompt.maxLength <= prop.maxLength, `${w}: prompt maxLength must be ≤ ${prop.maxLength}`)
      if (prop.minLength !== undefined && prop.minLength > 1)
        assert.ok((workflow.prompt.minLength ?? 0) >= prop.minLength, `${w}: prompt minLength must be ≥ ${prop.minLength}`)
    }
    for (const required of record.schema.required ?? []) {
      if (workflow.prompt && required === promptField) {
        assert.ok(workflow.prompt.required, `${w}: the schema requires ${required}`)
        continue
      }
      const role = Object.entries(workflow.media).find(([, spec]) => spec.field === required)?.[0]
      if (role) {
        assert.ok(workflow.requiredRoles?.includes(role), `${w}: the schema requires ${required}; add requiredRoles ["${role}"]`)
        continue
      }
      if (workflow.fixed && required in workflow.fixed) continue
      const key = Object.entries(workflow.params).find(([, f]) => f === required)?.[0]
      assert.ok(key || workflow.body, `${w}: the schema requires ${required}, which is never sent`)
      if (!key) continue
      const field = fields[key]
      const always =
        field.required ||
        field.type === "boolean" ||
        ((field.type === "enum" || field.type === "range") && !field.noDefault)
      assert.ok(always, `${w}: ${key} must always be sent (the schema requires ${required})`)
    }
  }
}

function checkField(where, key, field) {
  assert.ok(/^[a-z][A-Za-z0-9]*$/.test(key), `${where}: setting keys are camelCase (${key})`)
  switch (field.type) {
    case "enum":
      assert.ok(field.values.length >= 1, `${where}: ${key} has no values`)
      assert.equal(new Set(field.values).size, field.values.length, `${where}: ${key} duplicate values`)
      assert.ok(!field.values.includes(NONE), `${where}: ${key} lists the NONE value`)
      if (field.noDefault) assert.equal(field.default, NONE, `${where}: ${key} noDefault needs default NONE`)
      else assert.ok(field.values.includes(field.default), `${where}: ${key} default ${field.default} not in values`)
      if (field.integer) for (const v of field.values) assert.ok(Number.isInteger(Number(v)), `${where}: ${key} ${v} is not an integer`)
      break
    case "range":
      assert.ok(field.min <= field.default && field.default <= field.max, `${where}: ${key} default outside range`)
      if (rangeIsInteger(field)) assert.ok(Number.isInteger(field.default) && Number.isInteger(field.max), `${where}: ${key} integer range`)
      break
    case "text":
      if (field.maxLength !== undefined) assert.ok(field.maxLength >= 1, `${where}: ${key} maxLength`)
      break
    case "seed":
      assert.ok(Number.isInteger(field.min) && Number.isInteger(field.max) && field.min <= field.max, `${where}: ${key} seed range`)
      break
    case "boolean":
    case "lookup":
    case "color":
      break
    case "shots":
      assert.ok(Number.isInteger(field.minShots) && field.minShots >= 1 && field.minShots <= field.maxShots, `${where}: ${key} shot count`)
      assert.ok(field.promptMaxLength >= 1, `${where}: ${key} promptMaxLength`)
      assert.ok(Number.isInteger(field.minDuration) && field.minDuration >= 1 && field.minDuration <= field.maxDuration, `${where}: ${key} shot duration`)
      break
    case "palette":
      assert.ok(Number.isInteger(field.maxColors) && field.maxColors >= 1, `${where}: ${key} maxColors`)
      break
    default:
      assert.fail(`${where}: ${key} unknown setting type`)
  }
  if (field.dependsOn) assert.ok(/^[a-z][A-Za-z0-9]*$/.test(field.dependsOn.key) && field.dependsOn.key !== key, `${where}: ${key} dependsOn`)
}

function checkFieldAgainstSchema(where, field, prop) {
  const types = typesOf(prop)
  const values = enumOf(prop)
  switch (field.type) {
    case "enum": {
      assert.ok(values, `${where}: the schema property is not an enum`)
      const expected = field.values.map((v) => (field.integer ? Number(v) : v))
      for (const v of expected) assert.ok(values.includes(v), `${where}: ${JSON.stringify(v)} is not a documented value (${JSON.stringify(values)})`)
      if (!field.integer) assert.ok(values.every((v) => typeof v === "string"), `${where}: integer enum: set integer: true`)
      if (field.noDefault) assert.ok(prop.default === undefined || prop.default === null, `${where}: the schema has default ${prop.default}; noDefault is wrong`)
      else if (prop.default !== undefined && prop.default !== null)
        assert.equal(String(prop.default), field.default, `${where}: default must match the schema's ${prop.default}`)
      break
    }
    case "range": {
      assert.ok(types.includes("integer") || types.includes("number"), `${where}: not a numeric property`)
      if (types.includes("integer") && !types.includes("number")) assert.ok(rangeIsInteger(field), `${where}: the schema is integer`)
      if (prop.minimum !== undefined) assert.ok(field.min >= prop.minimum, `${where}: min ${field.min} < ${prop.minimum}`)
      if (prop.maximum !== undefined) assert.ok(field.max <= prop.maximum, `${where}: max ${field.max} > ${prop.maximum}`)
      if (field.noDefault) assert.ok(prop.default === undefined || prop.default === null, `${where}: the schema has a default; noDefault is wrong`)
      else if (prop.default !== undefined && prop.default !== null) assert.equal(field.default, prop.default, `${where}: default must match the schema's ${prop.default}`)
      break
    }
    case "boolean":
      if (field.send) {
        assert.ok(values, `${where}: string switch needs a schema enum`)
        for (const v of field.send) assert.ok(values.includes(v), `${where}: ${v} not documented`)
        if (prop.default !== undefined) assert.equal(prop.default, field.default ? field.send[0] : field.send[1], `${where}: default must match the schema's ${prop.default}`)
      } else {
        assert.ok(types.includes("boolean"), `${where}: not a boolean property`)
        if (prop.default !== undefined && prop.default !== null) assert.equal(field.default, prop.default, `${where}: default must match the schema's ${prop.default}`)
      }
      break
    case "text":
      assert.ok(types.includes("string"), `${where}: not a string property`)
      if (prop.maxLength !== undefined) assert.ok(field.maxLength !== undefined && field.maxLength <= prop.maxLength, `${where}: maxLength must be ≤ ${prop.maxLength}`)
      break
    case "seed":
      assert.ok(types.includes("integer") || types.includes("number"), `${where}: not a numeric property`)
      if (prop.minimum !== undefined) assert.ok(field.min >= prop.minimum, `${where}: seed min below ${prop.minimum}`)
      if (prop.maximum !== undefined) assert.ok(field.max <= prop.maximum, `${where}: seed max above ${prop.maximum}`)
      break
    case "lookup":
      assert.ok(types.includes("string"), `${where}: not a string property`)
      break
    case "shots": {
      assert.ok(types.includes("array"), `${where}: not an array property`)
      if (prop.maxItems !== undefined) assert.ok(field.maxShots <= prop.maxItems, `${where}: maxShots > ${prop.maxItems}`)
      if (prop.minItems !== undefined) assert.ok(field.minShots >= prop.minItems, `${where}: minShots < ${prop.minItems}`)
      const item = prop.items?.properties ?? {}
      assert.ok(item.prompt && item.duration, `${where}: items need prompt and duration`)
      if (item.prompt.maxLength !== undefined) assert.ok(field.promptMaxLength <= item.prompt.maxLength, `${where}: shot prompt > ${item.prompt.maxLength}`)
      if (item.duration.minimum !== undefined) assert.ok(field.minDuration >= item.duration.minimum, `${where}: shot duration below ${item.duration.minimum}`)
      if (item.duration.maximum !== undefined) assert.ok(field.maxDuration <= item.duration.maximum, `${where}: shot duration above ${item.duration.maximum}`)
      break
    }
    case "palette":
      assert.ok(types.includes("array"), `${where}: not an array property`)
      assert.ok(prop.items?.properties?.rgb, `${where}: items are not { rgb } objects`)
      if (prop.maxItems !== undefined) assert.ok(field.maxColors <= prop.maxItems, `${where}: maxColors > ${prop.maxItems}`)
      break
    case "color":
      assert.ok(types.includes("object") && prop.properties?.rgb, `${where}: not an { rgb } object`)
      break
  }
}

/** checkEntry plus every sample plane, for one entry. */
export function checkSamples(entry, options) {
  checkEntry(entry)
  const samples = samplePlanes(entry, options)
  for (const sample of samples)
    assertValidRequest(entry, sample.plane, { workflow: sample.workflow })
  return samples
}

/**
 * Workflow ids no sample reached. samplePlanes builds samples per declared
 * workflow, so this only catches a sample that routed elsewhere; the real
 * routing check is the `workflow` assertion in assertValidRequest.
 */
export function uncoveredWorkflows(entry, samples) {
  const reached = new Set(samples.map((s) => s.workflow))
  return entry.workflows.filter((w) => !reached.has(w.id)).map((w) => w.id)
}

/**
 * The other direction of checkEntry (which only checks entry ⊆ schema):
 * every documented property a workflow never sends, as "path field" lines.
 * A field counts as sent when it is a param, fixed, a media field, the prompt
 * field, or appears in any sample body (custom `body` hooks).
 */
export function unsentSchemaFields(entry) {
  const sent = new Map()
  const add = (path, field) => {
    const set = sent.get(path) ?? new Set()
    set.add(field)
    sent.set(path, set)
  }
  for (const sample of samplePlanes(entry)) {
    const { path, body } = assertValidRequest(entry, sample.plane, { workflow: sample.workflow })
    for (const key of Object.keys(body)) add(path, key)
  }
  for (const w of entry.workflows) {
    for (const field of Object.values(w.params)) add(w.path, field)
    for (const field of Object.keys(w.fixed ?? {})) add(w.path, field)
    for (const spec of Object.values(w.media)) add(w.path, spec.field)
    if (w.prompt) add(w.path, w.prompt.field ?? "prompt")
  }
  const out = new Set()
  for (const [path, fields] of sent)
    for (const prop of Object.keys(RECORDS.get(path)?.schema?.properties ?? {}))
      if (!fields.has(prop)) out.add(`${path} ${prop}`)
  return [...out].sort()
}

/**
 * Enum values and range bounds a workflow narrows against its schema, as
 * "path field ..." lines (checkEntry accepts any subset or narrower range).
 */
export function narrowedSchemaFields(entry) {
  const out = new Set()
  for (const w of entry.workflows) {
    const props = RECORDS.get(w.path)?.schema?.properties ?? {}
    const fields = effectiveSettings(entry, w)
    for (const [key, api] of Object.entries(w.params)) {
      const field = fields[key]
      const prop = props[api]
      if (!field || !prop) continue
      const values = enumOf(prop)
      if (field.type === "enum" && values?.length) {
        const ours = field.values.map((v) => (field.integer ? Number(v) : v))
        const missing = values.filter((v) => v !== null && !ours.includes(v))
        if (missing.length) out.add(`${w.path} ${api} enum without ${JSON.stringify(missing)}`)
      }
      if (field.type === "range" || field.type === "seed") {
        if (prop.minimum !== undefined && field.min !== prop.minimum) out.add(`${w.path} ${api} min ${field.min} (schema ${prop.minimum})`)
        if (prop.maximum !== undefined && field.max !== prop.maximum) out.add(`${w.path} ${api} max ${field.max} (schema ${prop.maximum})`)
      }
    }
  }
  return [...out].sort()
}

/** Every string anywhere in a JSON value. */
function deepStrings(value, out = []) {
  if (typeof value === "string") out.push(value)
  else if (Array.isArray(value)) for (const item of value) deepStrings(item, out)
  else if (value && typeof value === "object") for (const item of Object.values(value)) deepStrings(item, out)
  return out
}

/**
 * A direct-provider request (decision 13.33): the workflow's record in
 * docs/provider-model-schemas.json, an ajv-valid body (the stored form: our
 * reference URLs in the documented URL fields; the adapter tests validate
 * the inlined form too), every attachment sent, the prompt sent as typed.
 */
export function assertValidProviderRequest(entry, plane, { workflow: expected } = {}) {
  const resolved = resolvePlaneFor(entry, plane)
  const { request } = resolved
  const label = `${entry.id} → ${request.path}`
  if (MODELS.some((m) => m.id === entry.id))
    assert.deepEqual(toPlatform(plane), request, `${label}: toPlatform differs`)
  assert.equal(request.path, resolved.workflow.path, label)
  if (expected) assert.equal(resolved.workflow.id, expected, `${entry.id}: the sample for "${expected}" routed to "${resolved.workflow.id}"`)
  const record = PROVIDER_RECORDS.get(request.path)
  assert.ok(record, `${label}: not a provider record`)
  assert.equal(record.provider, entry.platform, `${label}: record of another provider`)
  const validate = validatorFor(request.path)
  assert.ok(validate(request.body), `${label}: body fails the schema\n  ${formatErrors(validate.errors)}\n  body: ${JSON.stringify(request.body)}`)
  const declared = new Set(Object.keys(record.schema.properties ?? {}))
  for (const key of Object.keys(request.body)) assert.ok(declared.has(key), `${label}: sends undeclared field "${key}"`)
  const strings = new Set(deepStrings(request.body))
  for (const url of allUrls(plane)) assert.ok(strings.has(url), `${label}: attachment ${url} was not sent`)
  const text = plane.prompt.text.trim()
  if (resolved.workflow.prompt?.required) assert.ok(text, `${label}: prompt required`)
  if (text) assert.ok(strings.has(text), `${label}: prompt not sent as typed`)
  return request
}

/** checkEntry for a direct-provider entry: metadata, records, sources and no inert setting. */
export function checkProviderEntry(entry) {
  const id = entry.id
  for (const key of ["id", "label", "provider", "description", "bestFor", "family"])
    assert.ok(typeof entry[key] === "string" && entry[key].trim(), `${id}: ${key} is required`)
  assert.ok(["google", "openai", "elevenlabs", "byteplus"].includes(entry.platform), `${id}: platform`)
  assert.equal(entry.status, "live", `${id}: provider entries are live (their docs)`)
  assert.ok(["image", "video", "audio"].includes(entry.surface), `${id}: surface`)
  for (const source of entry.sources) {
    assert.equal(source.kind, "docs", `${id}: source kind`)
    assert.match(source.url, /^https:\/\//, `${id}: source url`)
  }
  const sourceUrls = new Set(entry.sources.map((s) => s.url))
  for (const tab of entry.tabs) assert.ok(["create", "edit", "motion"].includes(tab), `${id}: tab ${tab}`)
  for (const badge of entry.badges ?? []) assert.ok(["NEW", "TOP", "FAST", "4K", "AUDIO"].includes(badge), `${id}: badge ${badge}`)
  for (const [key, field] of Object.entries(entry.settings)) checkField(id, key, field)
  const ids = entry.workflows.map((w) => w.id)
  assert.equal(new Set(ids).size, ids.length, `${id}: workflow ids are unique`)
  for (const workflow of entry.workflows) {
    const w = `${id}/${workflow.id}`
    const record = PROVIDER_RECORDS.get(workflow.path)
    assert.ok(record, `${w}: ${workflow.path} is not in docs/provider-model-schemas.json`)
    assert.equal(record.provider, entry.platform, `${w}: record of another provider`)
    assert.ok(sourceUrls.has(record.docsUrl), `${w}: sources must include ${record.docsUrl}`)
    assert.ok(workflow.body, `${w}: provider bodies are built by a custom body`)
    validatorFor(workflow.path)
    const fields = effectiveSettings(entry, workflow)
    for (const key of Object.keys(fields)) {
      const used = key in workflow.params || workflow.when?.[key] !== undefined || workflow.uses?.includes(key)
      assert.ok(used, `${w}: setting ${key} applies but is never sent or used (inert control)`)
    }
    for (const [role, spec] of Object.entries(workflow.media)) {
      const prop = record.schema.properties?.[spec.field]
      assert.ok(prop, `${w}: media field ${spec.field} is not in the schema`)
      const array = prop.type === "array" ? prop : (prop.anyOf ?? []).find((p) => p.type === "array")
      assert.ok(array, `${w}: ${role} goes into an array`)
      if (array.maxItems !== undefined) assert.ok(spec.max <= array.maxItems, `${w}: ${role} max ${spec.max} > ${array.maxItems}`)
    }
  }
}

export { resolveWorkflow }
