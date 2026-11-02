// The ComfyUI workflow library (decision 13.165): every listed workflow is a
// real ComfyUI graph under public/engine/workflows, loads exactly the models
// it lists (bare file names, no author subfolders), and names its maker and
// licence; the page is signed-in only.
import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

import { registerTsResolver } from "./catalog-harness.mjs"

registerTsResolver()
const lib = await import("../lib/engines/workflow-library.ts")
const paths = await import("../lib/auth/protected-paths.ts")

const DIR = path.join(process.cwd(), "public", "engine", "workflows")
const MODEL = /"([^"]+\.(?:safetensors|gguf|pth|pt|onnx))"/g

test("every listed workflow exists and is a ComfyUI graph", () => {
  assert.ok(lib.WORKFLOW_LIBRARY.length >= 2)
  const ids = new Set()
  for (const w of lib.WORKFLOW_LIBRARY) {
    assert.ok(!ids.has(w.id), `duplicate id ${w.id}`)
    ids.add(w.id)
    const graph = JSON.parse(fs.readFileSync(path.join(DIR, w.file), "utf8"))
    assert.ok(Array.isArray(graph.nodes) && graph.nodes.length > 0, w.file)
    assert.ok(Array.isArray(graph.links), w.file)
    assert.ok(w.credit && w.licence && w.steps.length > 0, w.id)
    if (w.licenceFile) assert.ok(fs.existsSync(path.join(DIR, w.licenceFile)), w.licenceFile)
  }
})

test("workflows load exactly the models they list, by bare file name", () => {
  for (const w of lib.WORKFLOW_LIBRARY) {
    const text = fs.readFileSync(path.join(DIR, w.file), "utf8")
    const loaded = new Set(
      [...text.matchAll(MODEL)].map((m) => m[1]).filter((m) => !m.startsWith("http"))
    )
    for (const m of loaded) assert.ok(!/[\\/]/.test(m), `${w.file} loads ${m} from a subfolder`)
    assert.deepEqual([...loaded].sort(), [...w.models].sort(), w.file)
  }
})

test("no file in the folder is left unlisted", () => {
  const listed = new Set(lib.WORKFLOW_LIBRARY.flatMap((w) => [w.file, w.licenceFile].filter(Boolean)))
  for (const f of fs.readdirSync(DIR)) assert.ok(listed.has(f), `${f} is not in the library`)
})

test("links point at the public folder, and the page needs a session", () => {
  assert.equal(lib.workflowHref("a.json"), "/engine/workflows/a.json")
  assert.ok(paths.isProtectedPath("/workflows"))
})

test("the installer fetches every library file, model and add-on (13.165)", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "installer", "manifest.json"), "utf8")
  )
  const step = manifest.parts.find((p) => p.kind === "workflows")
  assert.ok(step, "manifest has a workflows part")
  const files = lib.WORKFLOW_LIBRARY.flatMap((w) => [w.file, ...(w.licenceFile ? [w.licenceFile] : [])])
  assert.deepEqual([...step.files].sort(), [...new Set(files)].sort())
  const installed = new Set(manifest.parts.filter((p) => p.dest).map((p) => p.dest.split("/").pop()))
  const packs = new Set(manifest.parts.map((p) => p.renameTo).filter(Boolean))
  for (const w of lib.WORKFLOW_LIBRARY) {
    for (const m of w.models) assert.ok(installed.has(m), `${w.id}: installer lacks model ${m}`)
    for (const a of w.addOns) assert.ok(packs.has(a), `${w.id}: installer lacks add-on ${a}`)
  }
})
