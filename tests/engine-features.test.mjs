import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { registerTsResolver } from "./catalog-harness.mjs"

// Decision 13.116: what the user's engine can run, and what it is missing.

registerTsResolver()
const { engineFeatures, parseCapabilities } = await import("../lib/engines/features.ts")
const { UPSCALE_1080_NODES } = await import("../lib/local-gpu/workflows.ts")

const full = {
  LoadVideo: {}, GetVideoComponents: {}, VHS_VideoCombine: {},
  ArtifixUpscaleFrames: {}, UpscaleModelLoader: { input: { required: { model_name: [["RealESRGAN_x4plus.pth"]] } } },
  FrameInterpolate: {}, FrameInterpolationModelLoader: { input: { required: { model_name: ["COMBO", { options: ["film_net_fp16.safetensors"] }] } } },
  ArtifixRenderFilm: {}, ArtifixRemoveBackground: {}, ArtifixRemoveVideoBackground: {}, ArtifixTranscribe: {}, ArtifixReframe: {}, ArtifixStabilize: {}, ArtifixReverse: {},
  ...Object.fromEntries(UPSCALE_1080_NODES.filter((n) => n !== "UpscaleModelLoader").map((n) => [n, {}])),
}
const caps = { ffmpeg: true, onnxruntime: true, onnxGpu: true, birefnet: true, whisper: true }
const byId = (list) => Object.fromEntries(list.map((f) => [f.id, f]))

test("a fully set-up engine runs everything", () => {
  const features = engineFeatures(full, caps)
  assert.deepEqual(features.map((f) => f.id), ["upscale", "slowmo", "render", "cutout", "video-cutout", "reframe", "stabilize", "reverse", "captions"])
  assert.ok(features.every((f) => f.ok && f.missing === null))
})

test("a bare ComfyUI: every Artifix feature names what is missing", () => {
  const f = byId(engineFeatures({ LoadVideo: {}, GetVideoComponents: {}, VHS_VideoCombine: {}, UpscaleModelLoader: { input: { required: { model_name: [[]] } } } }, null))
  assert.ok(Object.values(f).every((x) => !x.ok))
  assert.match(f.upscale.missing, /upscale node is missing\. The Real-ESRGAN model is missing\. Run the latest Artifix installer/)
  assert.match(f.slowmo.missing, /frame interpolation pack/)
  assert.match(f.render.missing, /render node is missing\. The engine's Artifix nodes are out of date/)
})

test("an engine before 13.116 (no capabilities route) and a CPU-only one", () => {
  const old = byId(engineFeatures(full, null))
  assert.equal(old.upscale.ok, true)
  assert.equal(old.slowmo.ok, true)
  assert.equal(old.render.ok, false)
  assert.equal(old.cutout.ok, false)
  const noModel = byId(engineFeatures(full, { ...caps, birefnet: false, ffmpeg: false }))
  assert.match(noModel.cutout.missing, /BiRefNet model is missing/)
  assert.match(noModel["video-cutout"].missing, /BiRefNet model is missing\. FFmpeg is missing/)
  assert.match(noModel.reframe.missing, /BiRefNet model is missing\. FFmpeg is missing/)
  assert.match(noModel.render.missing, /FFmpeg is missing/)
  assert.match(noModel.stabilize.missing, /FFmpeg is missing/)
  assert.equal(byId(engineFeatures(full, { ...caps, onnxGpu: false })).cutout.ok, true)
  assert.match(byId(engineFeatures(full, { ...caps, whisper: false })).captions.missing, /faster-whisper is missing/)
})

test("capabilities are read strictly", () => {
  assert.deepEqual(parseCapabilities({ version: 1, ffmpeg: true, onnxruntime: "yes", birefnet: true }), { ffmpeg: true, onnxruntime: false, onnxGpu: false, birefnet: true, whisper: false })
  assert.equal(parseCapabilities({ version: 2 }), null)
  assert.equal(parseCapabilities(null), null)
  assert.equal(parseCapabilities("x"), null)
})

test("Artifix ComfyUI route: /artifix/capabilities (Python)", (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0) return t.skip("python3 not installed")
  const result = spawnSync("python3", ["-I", "-B", fileURLToPath(new URL("./python/test_capabilities.py", import.meta.url))], { encoding: "utf8" })
  assert.equal(result.status, 0, result.stdout + result.stderr)
})
