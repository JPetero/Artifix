import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.83: the rented-GPU engine (RunPod, Colab) installs exactly the
// models the "Your PC" workflows load, from the installer's own URLs, and
// accepts only the Artifix site, like the Windows installer.

registerTsResolver()
const { ENGINE_SITE_ORIGIN } = await import("../lib/engines/public.ts")
const { WORKFLOWS } = await import("../lib/local-gpu/workflows.ts")

const script = readFileSync(new URL("../public/engine/artifix-engine.sh", import.meta.url), "utf8")
const notebook = JSON.parse(readFileSync(new URL("../public/engine/artifix-engine.ipynb", import.meta.url), "utf8"))
const manifest = JSON.parse(readFileSync(new URL("../installer/manifest.json", import.meta.url), "utf8"))
const installer = readFileSync(new URL("../installer/ArtifixSetup.ps1", import.meta.url), "utf8")

const models = script
  .split("\n")
  .map((line) => line.match(/^(image|video) (models\/\S+) (https:\/\/\S+)$/))
  .filter(Boolean)
  .map(([, group, dest, url]) => ({ group, dest, url }))

test("every model comes from the installer manifest, same file and URL", () => {
  assert.ok(models.length >= 9)
  const byDest = new Map(manifest.parts.filter((p) => p.dest).map((p) => [p.dest, p.url]))
  for (const model of models) assert.equal(byDest.get(model.dest), model.url, model.dest)
})

test("the Your PC workflows find every file they load", () => {
  const names = new Set(models.map((m) => m.dest.split("/").pop()))
  for (const id of ["z-image", "qwen-edit", "wan22-i2v"]) {
    const spec = WORKFLOWS[id]
    const text = JSON.stringify(spec.template)
    for (const [, file] of text.matchAll(/"(?:clip_name|vae_name)":"([^"{]+)"/g)) assert.ok(names.has(file), `${id}: ${file}`)
    assert.ok(names.has(spec.defaults.model), `${id}: ${spec.defaults.model}`)
  }
})

test("one allowed origin everywhere, https only, never *", () => {
  assert.match(script, new RegExp(`ARTIFIX_ORIGIN:-${ENGINE_SITE_ORIGIN.replace(/\./g, "\\.")}\\}`))
  assert.match(installer, new RegExp(`\\$SiteOrigin = "${ENGINE_SITE_ORIGIN.replace(/\./g, "\\.")}"`))
  assert.match(script, /--enable-cors-header "\$ORIGIN"/)
  assert.doesNotMatch(script, /enable-cors-header\s+["']?\*/)
  assert.match(script, /https:\/\/\*\) ;;/)
})

test("the Colab notebook carries the same script", () => {
  const cell = notebook.cells.find((c) => c.cell_type === "code" && c.source.join("").startsWith("%%writefile /content/artifix-engine.sh"))
  assert.ok(cell)
  assert.equal(cell.source.join("").replace(/^%%writefile[^\n]*\n/, ""), script)
  assert.ok(notebook.cells.some((c) => c.source.join("").includes(ENGINE_SITE_ORIGIN)))
})

test("the origin guard ships everywhere the engine runs", () => {
  const guard = readFileSync(new URL("../comfyui/artifix_nodes/origin_guard.py", import.meta.url), "utf8")
  const publicGuard = readFileSync(new URL("../public/engine/artifix-guard.py", import.meta.url), "utf8")
  assert.ok(publicGuard.startsWith(guard), "the rented-GPU copy starts with the same module")
  assert.match(publicGuard, /install_from_args\(\)/)
  const init = readFileSync(new URL("../comfyui/artifix_nodes/__init__.py", import.meta.url), "utf8")
  assert.match(init, /from \.origin_guard import install_from_args/)
  assert.match(script, /curl -fsSL "\$ORIGIN\/engine\/nodes\/\$file" -o "custom_nodes\/artifix_nodes\/\$file"/)
  assert.match(installer, /artifix_nodes\\\*\.py/)
})

test("the rented engine gets every Artifix node, identical to the installer's (13.108)", () => {
  const source = new URL("../comfyui/artifix_nodes/", import.meta.url)
  const files = readdirSync(source).filter((name) => name.endsWith(".py")).sort()
  assert.ok(files.includes("film_render.py") && files.includes("origin_guard.py"))
  const listed = script.match(/^NODES="([^"]+)"$/m)?.[1].split(" ")
  assert.deepEqual(listed, files, "artifix-engine.sh NODES lists every node file")
  for (const name of files)
    assert.equal(
      readFileSync(new URL(`../public/engine/nodes/${name}`, import.meta.url), "utf8"),
      readFileSync(new URL(name, source), "utf8"),
      `public/engine/nodes/${name} is stale: run pnpm engine:nodes`
    )
  assert.match(script, /pip install --quiet imageio-ffmpeg/)
})
