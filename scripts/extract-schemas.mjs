// Re-extracts docs/higgsfield-model-schemas.json (the catalog's ground truth,
// decisions 1.4 and 9.3) from a local mirror of the docs pages: one markdown
// file per page, named like `models__seedance-2-5__text-to-video.md`, as
// split from https://docs.higgsfield.ai/docs/llms-full.txt.
//
//   pnpm schemas:extract <pagesDir> [outJson]
//
// Prints the workflows added, removed or changed against the current file, so
// the diff can be recorded in docs/decisions.md. Moved from the Phase 0
// scratch folder (%TEMP%\artifix-pw\extract-schemas.mjs); the record shape is
// unchanged.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DEFAULT_OUT = path.join(ROOT, "docs/higgsfield-model-schemas.json")

export function extractSchemas(pagesDir) {
  const files = fs
    .readdirSync(pagesDir)
    .filter((f) => /^models__[^_].*__.+\.md$/.test(f))
  const records = []
  const problems = []

  for (const f of files.sort()) {
    const md = fs.readFileSync(path.join(pagesDir, f), "utf8")
    const title = md.match(/^# (.+)$/m)?.[1]?.trim()
    const source = md.match(/^Source: (\S+)/m)?.[1]
    const endpointUrl = md.match(/\*\*Endpoint:\*\*\s*`([A-Z]+)\s+(\S+)`/)
    const endpointId = md.match(/\*\*Endpoint ID:\*\*\s*`([^`]+)`/)?.[1]
    const section = (name) => {
      const m = md.match(
        new RegExp(`^## ${name}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m")
      )
      return m ? m[1].trim() : null
    }
    const usage = section("Usage notes")
    const response = section("Response")
    // The complete JSON schema is a blockquoted fenced block after "**Complete JSON schema**".
    let schema = null
    const sm = md.match(
      /\*\*Complete JSON schema\*\*[\s\S]*?```json[^\n]*\n([\s\S]*?)\n>\s*```/
    )
    if (sm) {
      const raw = sm[1]
        .split("\n")
        .map((l) => l.replace(/^>\s?/, ""))
        .join("\n")
      try {
        schema = JSON.parse(raw)
      } catch (e) {
        problems.push(`${f}: schema JSON parse failed: ${e.message}`)
      }
    } else {
      problems.push(`${f}: no complete JSON schema block`)
    }
    if (!endpointId) problems.push(`${f}: no endpoint id`)
    const family = f.replace(/^models__/, "").split("__")[0]
    records.push({
      file: f,
      family,
      title,
      docsUrl: source,
      method: endpointUrl?.[1] ?? null,
      endpointUrl: endpointUrl?.[2] ?? null,
      endpointId: endpointId ?? null,
      required: schema?.required ?? null,
      properties: schema?.properties ? Object.keys(schema.properties) : null,
      schema,
      usageNotes: usage,
      response,
    })
  }
  return {
    generatedFrom: "https://docs.higgsfield.ai/docs/llms-full.txt",
    count: records.length,
    problems,
    records,
  }
}

/** Workflows added, removed or changed (schema or usage notes) between two outputs. */
export function diffSchemas(before, after) {
  const key = (r) => r.endpointId ?? r.file
  const old = new Map((before?.records ?? []).map((r) => [key(r), r]))
  const next = new Map(after.records.map((r) => [key(r), r]))
  const added = [...next.keys()].filter((k) => !old.has(k))
  const removed = [...old.keys()].filter((k) => !next.has(k))
  const changed = [...next.keys()].filter((k) => {
    const a = old.get(k)
    const b = next.get(k)
    return (
      a &&
      (JSON.stringify(a.schema) !== JSON.stringify(b.schema) ||
        a.usageNotes !== b.usageNotes ||
        a.docsUrl !== b.docsUrl)
    )
  })
  return { added, removed, changed }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const [pagesDir, outArg] = process.argv.slice(2)
  if (!pagesDir) {
    console.error("Usage: pnpm schemas:extract <pagesDir> [outJson]")
    process.exit(2)
  }
  const outFile = outArg ? path.resolve(outArg) : DEFAULT_OUT
  const before = fs.existsSync(outFile)
    ? JSON.parse(fs.readFileSync(outFile, "utf8"))
    : null
  const out = extractSchemas(pagesDir)
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1))
  console.log(`records=${out.records.length} problems=${out.problems.length}`)
  for (const p of out.problems) console.log("  " + p)
  const { added, removed, changed } = diffSchemas(before, out)
  for (const k of added) console.log(`  + ${k}`)
  for (const k of removed) console.log(`  - ${k}`)
  for (const k of changed) console.log(`  ~ ${k}`)
  if (!added.length && !removed.length && !changed.length)
    console.log("  no workflow changes")
}
