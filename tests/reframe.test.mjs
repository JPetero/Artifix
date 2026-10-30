import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.118: reframe a clip to the film's shape, following its subject.

registerTsResolver()
const browser = await import("../lib/engines/comfy-browser.ts")
const ready = () =>
  spawnSync("python3", ["-c", "import numpy, PIL"]).status === 0 &&
  spawnSync("ffmpeg", ["-version"]).status === 0

test("Artifix ComfyUI node: reframe (Python)", (t) => {
  if (!ready()) return t.skip("python3 with numpy and Pillow, or ffmpeg, not installed")
  const result = spawnSync("python3", ["-I", "-B", fileURLToPath(new URL("./python/test_reframe.py", import.meta.url))], { encoding: "utf8", timeout: 300_000 })
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test("runReframe: sends the clip, the node crops it, the tall clip comes back", async (t) => {
  if (!ready()) return t.skip("python3 with numpy and Pillow, or ffmpeg, not installed")
  const root = mkdtempSync(join(tmpdir(), "artifix-reframe-"))
  const input = join(root, "input", "artifix")
  const output = join(root, "output", "artifix")
  for (const d of [input, output]) mkdirSync(d, { recursive: true })
  assert.equal(spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x180:r=12:d=1", "-pix_fmt", "yuv420p", join(root, "wide.mp4")]).status, 0)
  const nodes = fileURLToPath(new URL("../comfyui/artifix_nodes", import.meta.url))
  let history = null
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x")
    const body = await new Promise((resolve) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => resolve(Buffer.concat(parts))) })
    const send = (value) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)) }
    if (url.pathname === "/wide.mp4") return res.end(readFileSync(join(root, "wide.mp4")))
    if (url.pathname === "/object_info") return send({ ArtifixReframe: {} })
    if (url.pathname === "/upload/image") {
      const form = await new Request("http://x", { method: "POST", headers: req.headers, body }).formData()
      const file = form.get("image")
      writeFileSync(join(input, file.name), Buffer.from(await file.arrayBuffer()))
      return send({ name: file.name, subfolder: "artifix", type: "input" })
    }
    if (url.pathname === "/prompt") {
      const { prompt } = JSON.parse(body.toString())
      assert.equal(prompt.reframe.inputs.aspect, "9:16")
      const script = `
import os, sys
import numpy as np
sys.path.insert(0, ${JSON.stringify(nodes)})
import reframe
run = lambda x: (x[:, :1] > 0).astype(np.float32) * 40 - 20
reframe.reframe_video(run, "ffmpeg", os.path.join(${JSON.stringify(input)}, ${JSON.stringify(prompt.reframe.inputs.video)}), os.path.join(${JSON.stringify(output)}, "tall.mp4"), "9:16", stride=4)
`
      const run = spawnSync("python3", ["-I", "-B", "-c", script], { encoding: "utf8" })
      history = run.status === 0
        ? { status: { completed: true, status_str: "success" }, outputs: { reframe: { gifs: [{ filename: "tall.mp4", subfolder: "artifix", type: "output" }] } } }
        : { status: { completed: true, status_str: "error", messages: [["execution_error", { exception_message: run.stderr }]] } }
      return send({ prompt_id: "p1" })
    }
    if (url.pathname === "/history/p1") return send({ p1: history })
    if (url.pathname === "/view") return res.end(readFileSync(join(output, url.searchParams.get("filename"))))
    res.statusCode = 404
    res.end()
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    const file = await browser.runReframe(base, `${base}/wide.mp4`, "9:16", {})
    assert.ok(history?.status.status_str === "success", JSON.stringify(history))
    writeFileSync(join(root, "back.mp4"), Buffer.from(await file.arrayBuffer()))
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", join(root, "back.mp4")], { encoding: "utf8" })
    assert.equal(probe.stdout.trim(), "100,180")
  } finally {
    server.close()
  }
})
