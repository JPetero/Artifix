// Imports the console-documented models (decisions 13.10) from the PUBLIC,
// signed-out console model records: the same data open.higgsfield.ai renders
// at /models/<id>/playground. Read-only GETs, no credentials, no cookies.
//
//   pnpm schemas:console            fetch every id below and rewrite the outputs
//   pnpm schemas:console --offline  rebuild from the saved raw records only
//
// Writes:
//   docs/research/console-models/<slug>.json  the raw record, unchanged
//   docs/console-model-schemas.json           records in the same shape as
//                                             docs/higgsfield-model-schemas.json
// A record that is missing, not docs-enabled, not available or without a usable
// input_schema is listed under `unavailable` and kept out of `records`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const RAW_DIR = join(ROOT, "docs/research/console-models")
const OUT = join(ROOT, "docs/console-model-schemas.json")
const API = "https://dash.higgsfield.ai/api/v2/app-models"

/** The 8 console-documented ids (decisions 13.10, model-catalog §6.2 U17, U18, U27, U28). */
export const CONSOLE_IDS = [
  "kling-video/v4.0/text-to-video",
  "kling-video/v4.0/image-to-video",
  "kling-video/v4.0/reference-to-video",
  "kling-video/v4.0/video-edit",
  "higgsfield/genjutsu-light/motion-transfer/v1.0",
  "higgsfield/genjutsu-light/object-swap/v1.0",
  "higgsfield/ai-influencer",
  "higgsfield-ai/soul/v2/image-to-image",
]

export function rawFileName(id) {
  return `${id.replaceAll("/", "__")}.json`
}

export function playgroundUrl(id) {
  return `https://open.higgsfield.ai/models/${id}/playground`
}

async function fetchRecord(id) {
  const url = `${API}/${id}/`
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) return { error: `HTTP ${response.status} from ${url}` }
  const type = response.headers.get("content-type") ?? ""
  if (!type.includes("application/json"))
    return { error: `Unexpected content type ${type} from ${url}` }
  return { record: await response.json() }
}

/** Body of the first heading (any level) matching `pattern`, up to the next heading of the same or a higher level. */
function section(markdown, pattern) {
  const lines = markdown.split("\n")
  const start = lines.findIndex(
    (line) => /^#{1,6} /.test(line) && pattern.test(line)
  )
  if (start < 0) return null
  const level = lines[start].match(/^#+/)[0].length
  const end = lines.findIndex(
    (line, i) => i > start && new RegExp(`^#{1,${level}} `).test(line)
  )
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim()
}

const BOILERPLATE =
  /Calling the API|Authentication|Queue|Request examples|SDK setup|Install|Setup|Results and polling|Request parameters/i

/** Every level-2 section that is not SDK or auth boilerplate, without code blocks. */
function usageNotes(markdown) {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, "")
  const parts = withoutCode.split(/^(?=## )/m).slice(1)
  const kept = parts.filter(
    (part) => !BOILERPLATE.test(part.split("\n", 1)[0] ?? "")
  )
  const text = kept.join("\n").trim()
  return text || null
}

/** Turns one raw console record into a docs-shaped record, or a reason it is unusable. */
export function toSchemaRecord(id, raw) {
  if (!raw || typeof raw !== "object") return { reason: "no record" }
  if (raw.slug !== id) return { reason: `slug mismatch (${raw.slug})` }
  if (raw.docs_enabled !== true) return { reason: "docs_enabled is not true" }
  if (raw.availability_state !== "available")
    return { reason: `availability_state is ${raw.availability_state}` }
  const schema = raw.input_schema
  if (
    !schema ||
    schema.type !== "object" ||
    !schema.properties ||
    Object.keys(schema.properties).length === 0
  )
    return { reason: "no usable input_schema" }
  const markdown = typeof raw.markdown_docs === "string" ? raw.markdown_docs : ""
  const endpointUrl = markdown.match(
    /POST request to `(https:\/\/api\.higgsfield\.ai\/[^`]+)`/
  )?.[1]
  if (endpointUrl && endpointUrl !== `https://api.higgsfield.ai/${id}`)
    return { reason: `markdown names another endpoint (${endpointUrl})` }
  const modelId = markdown.match(/\*\*Model ID:\*\*\s*`([^`]+)`/)?.[1]
  if (modelId && modelId !== id)
    return { reason: `markdown names another model id (${modelId})` }
  return {
    record: {
      file: `research/console-models/${rawFileName(id)}`,
      family: raw.family?.slug ?? null,
      title: [raw.title, raw.variant_title].filter(Boolean).join(" — "),
      docsUrl: playgroundUrl(id),
      method: "POST",
      endpointUrl: endpointUrl ?? `https://api.higgsfield.ai/${id}`,
      endpointId: id,
      required: schema.required ?? [],
      properties: Object.keys(schema.properties),
      schema,
      usageNotes: usageNotes(markdown),
      parameters: section(markdown, /Request parameters/i),
      response: section(markdown, /Results and polling|Response/i),
      outputType: raw.output_type ?? null,
      availability: raw.availability_state,
    },
  }
}

export async function importConsoleSchemas({ offline = false } = {}) {
  mkdirSync(RAW_DIR, { recursive: true })
  const records = []
  const unavailable = []
  const problems = []
  for (const id of CONSOLE_IDS) {
    const file = join(RAW_DIR, rawFileName(id))
    let raw = null
    if (offline) {
      if (existsSync(file)) raw = JSON.parse(readFileSync(file, "utf8"))
    } else {
      try {
        const fetched = await fetchRecord(id)
        if (fetched.error) problems.push(`${id}: ${fetched.error}`)
        else {
          raw = fetched.record
          writeFileSync(file, JSON.stringify(raw, null, 2) + "\n")
        }
      } catch (error) {
        problems.push(`${id}: ${error instanceof Error ? error.message : error}`)
      }
    }
    const result = raw ? toSchemaRecord(id, raw) : { reason: "record missing" }
    if (result.record) records.push(result.record)
    else unavailable.push({ endpointId: id, reason: result.reason })
  }
  const out = {
    generatedFrom: `${API}/<id>/ (public, signed out; rendered at open.higgsfield.ai/models/<id>/playground)`,
    fetchedAt: offline ? null : new Date().toISOString(),
    count: records.length,
    problems,
    unavailable,
    records,
  }
  if (offline && existsSync(OUT)) {
    const previous = JSON.parse(readFileSync(OUT, "utf8"))
    out.fetchedAt = previous.fetchedAt ?? null
  }
  writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n")
  return out
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const out = await importConsoleSchemas({
    offline: process.argv.includes("--offline"),
  })
  console.log(`records=${out.count} unavailable=${out.unavailable.length}`)
  for (const p of out.problems) console.log(`  problem: ${p}`)
  for (const u of out.unavailable)
    console.log(`  unavailable: ${u.endpointId} (${u.reason})`)
  for (const r of out.records)
    console.log(`  ${r.endpointId} [${r.properties.join(",")}]`)
}
