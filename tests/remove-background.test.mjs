import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

// Decision 13.111: the engine's background removal node (Python). The real
// BiRefNet model runs too when ARTIFIX_BIREFNET points at its ONNX file.

test("Artifix ComfyUI node: remove background pre- and post-processing (Python)", (t) => {
  const py = spawnSync("python3", ["-c", "import numpy, PIL"])
  if (py.status !== 0) return t.skip("python3 with numpy and Pillow not installed")
  const result = spawnSync(
    "python3",
    ["-I", "-B", fileURLToPath(new URL("./python/test_remove_background.py", import.meta.url))],
    { encoding: "utf8", timeout: 300_000 }
  )
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test("runCutout: uploads, runs the node on a stand-in ComfyUI, brings the PNG back", async (t) => {
  if (spawnSync("python3", ["-c", "import numpy, PIL"]).status !== 0)
    return t.skip("python3 with numpy and Pillow not installed")
  const { createServer } = await import("node:http")
  const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { registerTsResolver } = await import("./catalog-harness.mjs")
  registerTsResolver()
  const browser = await import("../lib/engines/comfy-browser.ts")
  const root = mkdtempSync(join(tmpdir(), "artifix-cutout-"))
  const input = join(root, "input", "artifix")
  const output = join(root, "output", "artifix")
  for (const d of [input, output]) mkdirSync(d, { recursive: true })
  // A white square on a dark background, as the "photo".
  const make = spawnSync("python3", ["-I", "-c", `
from PIL import Image
im = Image.new("RGB", (800, 600), (20, 30, 40)); im.paste((240, 240, 240), (200, 150, 600, 450))
im.save(${JSON.stringify(join(root, "photo.jpg"))}, quality=95)`])
  assert.equal(make.status, 0, String(make.stderr))
  const nodes = fileURLToPath(new URL("../comfyui/artifix_nodes", import.meta.url))
  const model = process.env.ARTIFIX_BIREFNET
  let history = null
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x")
    const body = await new Promise((resolve) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => resolve(Buffer.concat(parts))) })
    const send = (value) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)) }
    if (url.pathname === "/photo.jpg") return res.end(readFileSync(join(root, "photo.jpg")))
    if (url.pathname === "/object_info") return send({ ArtifixRemoveBackground: {} })
    if (url.pathname === "/upload/image") {
      const form = await new Request("http://x", { method: "POST", headers: req.headers, body }).formData()
      const file = form.get("image")
      writeFileSync(join(input, file.name), Buffer.from(await file.arrayBuffer()))
      return send({ name: file.name, subfolder: "artifix", type: "input" })
    }
    if (url.pathname === "/prompt") {
      const { prompt } = JSON.parse(body.toString())
      assert.equal(prompt.cutout.class_type, "ArtifixRemoveBackground")
      const script = `
import os, sys
import numpy as np
sys.path.insert(0, ${JSON.stringify(nodes)})
import remove_background as rb
from PIL import Image
model = ${JSON.stringify(model ?? "")}
run = rb.session_for(model) if model else (lambda x: (x[:, :1] > 0).astype(np.float32) * 40 - 20)
out = rb.cutout(run, Image.open(os.path.join(${JSON.stringify(input)}, ${JSON.stringify(prompt.cutout.inputs.image)})))
out.save(os.path.join(${JSON.stringify(output)}, "cutout.png"))
`
      const run = spawnSync("python3", ["-I", "-B", "-c", script], { encoding: "utf8" })
      history = run.status === 0
        ? { status: { completed: true, status_str: "success" }, outputs: { cutout: { images: [{ filename: "cutout.png", subfolder: "artifix", type: "output" }] } } }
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
    const file = await browser.runCutout(base, `${base}/photo.jpg`, {})
    assert.ok(history?.status.status_str === "success", JSON.stringify(history))
    assert.equal(file.type, "image/png")
    writeFileSync(join(root, "back.png"), Buffer.from(await file.arrayBuffer()))
    const check = spawnSync("python3", ["-I", "-c", `
from PIL import Image
im = Image.open(${JSON.stringify(join(root, "back.png"))})
assert im.mode == "RGBA" and im.size == (800, 600), (im.mode, im.size)
assert im.getpixel((400, 300))[3] > 200 and im.getpixel((15, 15))[3] < 30
`], { encoding: "utf8" })
    assert.equal(check.status, 0, check.stderr)
  } finally {
    server.close()
  }
})
