import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"

import { createMockComfy } from "../scripts/mock-comfyui/mock.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// Local GPU video production (decision 13.60): LoRA ↔ model architecture,
// LoRAs on both Wan 14B experts, Wan 2.2 14B text to video, motion prompts,
// scene presets, batches, the one-prompt-at-a-time queue, lost prompts,
// readable GPU errors, output integrity, live progress and export.

registerTsResolver()

const compat = await import("../lib/local-gpu/lora-compat.ts")
const wf = await import("../lib/local-gpu/workflows.ts")
const chars = await import("../lib/local-gpu/characters.ts")
const motion = await import("../lib/local-gpu/motion.ts")
const presets = await import("../lib/local-gpu/presets.ts")
const batch = await import("../lib/local-gpu/batch.ts")
const progress = await import("../lib/local-gpu/progress.ts")
const library = await import("../lib/local-gpu/lora-library.ts")
const client = await import("../lib/local-gpu/comfy-client.ts")
const runnerModule = await import("../lib/local-gpu/runner.ts")
const { createJobStore } = await import("../lib/local-gpu/jobs.ts")
const { detectFfmpeg, runFfmpeg } = await import("../lib/local-gpu/ffmpeg.ts")
const config = await import("../lib/local-gpu/config.ts")

// Synthetic safetensors headers in the key layouts trainers write.
const HEADERS = {
  wan14bI2v: {
    "diffusion_model.blocks.0.self_attn.q.lora_A.weight": [32, 5120],
    "diffusion_model.blocks.0.self_attn.q.lora_B.weight": [5120, 32],
    "diffusion_model.blocks.0.cross_attn.k_img.lora_A.weight": [32, 5120],
  },
  wan13b: { "lora_unet_blocks_0_self_attn_q.lora_down.weight": [16, 1536] },
  wan5b: { "diffusion_model.blocks.3.self_attn.q.lora_A.weight": [16, 3072] },
  sdxl: {
    "lora_unet_input_blocks_4_1_transformer_blocks_0_attn2_to_k.lora_down.weight":
      [32, 2048],
    "lora_te2_text_model_encoder_layers_0_mlp_fc1.lora_down.weight": [32, 1280],
  },
  sd15: {
    "lora_unet_down_blocks_0_attentions_0_transformer_blocks_0_attn2_to_k.lora_down.weight":
      [8, 768],
    "lora_te_text_model_encoder_layers_0_mlp_fc1.lora_down.weight": [8, 768],
  },
  flux: { "lora_unet_double_blocks_0_img_attn_qkv.lora_down.weight": [16, 3072] },
  qwen: { "transformer_blocks.0.img_mlp.net.0.proj.lora_A.weight": [16, 3072] },
}

let mock
let dir
before(async () => {
  mock = await createMockComfy({
    loras: {
      "mia_wan14b.safetensors": { tensors: HEADERS.wan14bI2v },
      "mia_sdxl.safetensors": { tensors: HEADERS.sdxl },
      "style_meta_only.safetensors": {
        tensors: {},
        metadata: { ss_base_model_version: "sdxl_base_v1-0" },
      },
      "mystery.safetensors": { tensors: {} },
      "loli_style.safetensors": { tensors: HEADERS.sdxl },
    },
  }).listen()
  dir = await mkdtemp(join(tmpdir(), "artifix-local-video-"))
})
after(async () => {
  await mock?.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})

test("LoRA architecture from tensor shapes, metadata and name", () => {
  const d = (tensors) => compat.detectFromShapes(tensors)
  assert.equal(d(HEADERS.wan14bI2v).architecture, "wan-14b")
  assert.equal(d(HEADERS.wan14bI2v).imageAttention, true)
  assert.equal(d(HEADERS.wan13b).architecture, "wan21-1.3b")
  assert.equal(d(HEADERS.wan5b).architecture, "wan22-5b")
  assert.equal(d(HEADERS.sdxl).architecture, "sdxl")
  assert.equal(d(HEADERS.sd15).architecture, "sd15")
  assert.equal(d(HEADERS.flux).architecture, "flux")
  assert.equal(d(HEADERS.qwen).architecture, "qwen-image")
  assert.equal(d({}), null)
  assert.equal(
    d({ "blocks.0.self_attn.q.lora_A.weight": [8, 999] }).architecture,
    "unknown"
  )
  assert.equal(
    compat.detectFromMetadata({ "modelspec.architecture": "wan2.1-t2v-14b" })
      .architecture,
    "wan-14b"
  )
  assert.equal(
    compat.detectFromMetadata({ ss_base_model_version: "flux1" }).architecture,
    "flux"
  )
  assert.equal(compat.detectFromName("anna_wan2.1_1.3B_v2.safetensors").architecture, "wan21-1.3b")
  // Shapes win over a misleading name and metadata.
  const both = compat.detectLora({
    name: "sdxl_style.safetensors",
    tensors: HEADERS.wan5b,
    metadata: { ss_base_model_version: "sdxl_base_v1-0" },
  })
  assert.deepEqual([both.architecture, both.confidence], ["wan22-5b", "shapes"])
  assert.equal(compat.detectLora({ name: "x.safetensors" }).confidence, "none")
})

test("compatibility: refuse what cannot apply, warn what is unverified", () => {
  const shapes = (architecture, extra = {}) => ({
    architecture,
    confidence: "shapes",
    ...extra,
  })
  assert.equal(
    compat.checkCompatibility("a", shapes("wan-14b"), "wan-14b").status,
    "compatible"
  )
  const wrong = compat.checkCompatibility("a", shapes("sdxl"), "wan-14b")
  assert.equal(wrong.status, "incompatible")
  assert.match(wrong.message, /SDXL LoRA and cannot apply to Wan 14B/)
  // Same family, other size: still incompatible.
  assert.equal(
    compat.checkCompatibility("a", shapes("wan21-1.3b"), "wan-14b").status,
    "incompatible"
  )
  // A name-only guess never blocks.
  assert.equal(
    compat.checkCompatibility(
      "a",
      { architecture: "sdxl", confidence: "name" },
      "wan-14b"
    ).status,
    "unknown"
  )
  assert.equal(
    compat.checkCompatibility(
      "a",
      { architecture: "unknown", confidence: "none" },
      "wan-14b"
    ).status,
    "unknown"
  )
  const i2v = compat.checkCompatibility(
    "a",
    shapes("wan-14b", { imageAttention: true }),
    "wan-14b",
    true
  )
  assert.equal(i2v.status, "compatible")
  assert.match(i2v.note, /image cross-attention/)
  // An operator override counts as certain.
  assert.equal(
    compat.effectiveDetection({ override: "flux" }, "x.safetensors").confidence,
    "shapes"
  )
})

test("workflow architecture follows the chosen Wan model file", () => {
  assert.equal(wf.workflowArchitecture("wan-t2v"), "wan21-1.3b")
  assert.equal(
    wf.workflowArchitecture("wan-t2v", "wan2.1_t2v_14B_fp8_scaled.safetensors"),
    "wan-14b"
  )
  assert.equal(wf.workflowArchitecture("wan22-t2v"), "wan22-5b")
  assert.equal(wf.workflowArchitecture("wan22-14b-t2v"), "wan-14b")
  assert.equal(wf.workflowArchitecture("sdxl-t2i", "anything.safetensors"), "sdxl")
  for (const id of wf.WORKFLOW_IDS)
    assert.ok(compat.isArchitecture(wf.WORKFLOWS[id].architecture.default), id)
})

test("Wan 2.2 14B text to video: both experts, LoRAs on both, no placeholders", () => {
  const params = wf.resolveParams("wan22-14b-t2v", {
    prompt: "an adult woman walks along the beach at sunset",
    seed: 5,
    loras: [
      { name: "mia_wan14b.safetensors", strength: 0.9 },
      { name: "skin.safetensors", strength: 0.4 },
    ],
  })
  assert.deepEqual([params.width, params.height, params.frames, params.fps], [720, 1280, 81, 16])
  const g = wf.buildWorkflow("wan22-14b-t2v", params, "job")
  assert.doesNotMatch(JSON.stringify(g), /\{\{/)
  assert.equal(g["95"].inputs.unet_name, "wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors")
  assert.equal(g["96"].inputs.unet_name, "wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors")
  // Shift 5, as ComfyUI's video_wan2_2_14B_t2v template (0.11.96).
  assert.equal(g["104"].inputs.shift, 5)
  assert.equal(g["103"].inputs.shift, 5)
  // High-noise expert: 95 → lora0 → lora1 → 104; low-noise: 96 → lora0_96 → lora1_96 → 103.
  assert.deepEqual(g.lora0.inputs.model, ["95", 0])
  assert.deepEqual(g["104"].inputs.model, ["lora1", 0])
  assert.deepEqual(g.lora0_96.inputs.model, ["96", 0])
  assert.deepEqual(g.lora1_96.inputs.model, ["lora0_96", 0])
  assert.deepEqual(g["103"].inputs.model, ["lora1_96", 0])
  assert.equal(g.lora1_96.inputs.strength_model, 0.4)
  assert.deepEqual(g["86"].inputs.latent_image, ["74", 0])
  assert.equal(g["86"].inputs.end_at_step, 20)
  assert.equal(g["85"].inputs.start_at_step, 20)
  assert.ok(wf.missingFiles("wan22-14b-t2v", {}).message.includes("wan2.2_t2v_low_noise_14B"))

  // T2V Lightning: the template's own 4-step LoRA pair, 4 steps at CFG 1.
  const t2vLight = wf.resolveParams("wan22-14b-t2v-lightning", { prompt: "x" })
  assert.deepEqual([t2vLight.steps, t2vLight.cfg], [4, 1])
  const tl = wf.buildWorkflow("wan22-14b-t2v-lightning", t2vLight, "j")
  assert.equal(tl.lightning_high.inputs.lora_name, "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors")
  assert.equal(tl.lightning_low.inputs.lora_name, "wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors")
  assert.deepEqual([tl["86"].inputs.end_at_step, tl["85"].inputs.start_at_step], [2, 2])
  assert.equal(wf.missingFiles("wan22-14b-t2v-lightning", {}).missing.length, 6)

  // I2V Lightning: the character LoRA sits in front of Lightning on both experts.
  const light = wf.buildWorkflow(
    "wan22-14b-i2v-lightning",
    wf.resolveParams("wan22-14b-i2v-lightning", {
      prompt: "x",
      image: "artifix/start.png",
      loras: [{ name: "mia_wan14b.safetensors", strength: 1 }],
    }),
    "j"
  )
  assert.deepEqual(light.lightning_high.inputs.model, ["lora0", 0])
  assert.deepEqual(light.lightning_low.inputs.model, ["lora0_96", 0])
  assert.deepEqual(light["103"].inputs.model, ["lightning_low", 0])
})

test("characters apply model and LoRAs only to their own architecture", () => {
  const base = {
    id: "c",
    name: "Mia",
    loras: [{ name: "mia.safetensors", strength: 0.9 }],
    prompt: "mia, adult woman",
    negative: "",
    seed: { mode: "fixed", seed: 1 },
    createdAt: "",
  }
  const zImage = { ...base, modelSource: "unets", model: "z_image_bf16.safetensors" }
  assert.equal(chars.characterArchitecture(zImage), "z-image")
  // Same loader type (UNETLoader), different architecture: not applied.
  const onWan = chars.applyCharacter(zImage, "wan22-14b-t2v", { prompt: "walks" })
  assert.equal(onWan.params.loras, undefined)
  assert.equal(onWan.params.model, undefined)
  assert.equal(onWan.params.prompt, "mia, adult woman, walks")
  const wan14 = { ...base, modelSource: "unets", architecture: "wan-14b" }
  assert.deepEqual(
    chars.applyCharacter(wan14, "wan22-14b-i2v", { prompt: "x" }).params.loras,
    base.loras
  )
  assert.equal(
    chars.applyCharacter(wan14, "wan22-t2v", { prompt: "x" }).params.loras,
    undefined
  )
  // Older presets without a model or architecture keep the loader rule.
  const legacy = { ...base, modelSource: "unets" }
  assert.deepEqual(
    chars.applyCharacter(legacy, "wan22-t2v", { prompt: "x" }).params.loras,
    base.loras
  )
})

test("motion and camera compose into the video prompt", () => {
  assert.equal(
    motion.composeVideoPrompt({
      prompt: "an adult woman on a balcony at night.",
      motion: "she turns toward the camera, ",
      camera: "push-in",
    }),
    "an adult woman on a balcony at night. she turns toward the camera. slow dolly in toward the subject"
  )
  assert.equal(motion.composeVideoPrompt({ prompt: "x", camera: "none" }), "x")
  assert.equal(motion.isCameraMove("orbit-left"), true)
  assert.equal(motion.isCameraMove("warp"), false)
  for (const move of Object.keys(motion.CAMERA_MOVES))
    assert.ok(motion.CAMERA_LABELS[move], move)
})

test("scene presets: validated, stored locally, removable", async () => {
  const form = {
    presetName: "Balcony night",
    workflow: "wan22-14b-t2v",
    prompt: "an adult woman on a balcony",
    negative: "blurry",
    motion: "hair moves in the wind",
    camera: "orbit-left",
    width: "720",
    height: "1280",
    frames: "81",
    fps: "",
    steps: "40",
    cfg: "3.5",
  }
  const parsed = presets.parseScenePreset((k) => form[k] ?? "")
  assert.deepEqual(parsed.settings, { width: 720, height: 1280, frames: 81, steps: 40, cfg: 3.5 })
  assert.equal(parsed.camera, "orbit-left")
  assert.equal(parsed.workflow, "wan22-14b-t2v")
  assert.match(presets.parseScenePreset(() => "").error, /Name/)
  assert.match(
    presets.parseScenePreset((k) => ({ ...form, cfg: "abc" })[k] ?? "").error,
    /cfg/
  )
  const store = presets.createPresetStore(join(dir, "presets"))
  const saved = await store.add(parsed)
  assert.equal((await store.list())[0].name, "Balcony night")
  assert.equal(await store.remove(saved.id), true)
  assert.deepEqual(await store.list(), [])
})

test("batch plans: variations × seeds, capped; disk check; unique export names", async () => {
  const items = batch.planBatch({
    prompt: "an adult woman, portrait",
    variations: ["red dress", "", "white dress"],
    perPrompt: 3,
    seed: 100,
    seedMode: "increment",
  })
  assert.equal(items.length, 6)
  assert.deepEqual(items.map((i) => i.seed), [100, 101, 102, 100, 101, 102])
  assert.equal(items[3].prompt, "an adult woman, portrait, white dress")
  let n = 0
  const random = batch.planBatch({
    prompt: "x",
    variations: [],
    perPrompt: 2,
    seed: 0,
    seedMode: "random",
    pick: () => ++n * 7,
  })
  assert.deepEqual(random.map((i) => i.seed), [7, 14])
  assert.equal(
    batch.planBatch({ prompt: "x", variations: [], perPrompt: 500, seed: 0, seedMode: "increment" }).length,
    batch.MAX_BATCH
  )
  assert.equal(batch.diskShortfall(null, 10, "video"), null)
  assert.equal(batch.diskShortfall(100 * 1024 ** 3, 10, "video"), null)
  assert.match(batch.diskShortfall(3 * 1024 ** 3, 10, "video"), /Not enough disk space/)
  assert.ok((await batch.freeBytes(dir)) > 0)

  const job = {
    id: "0123abcd-0000-4000-8000-000000000000",
    workflow: "wan22-14b-t2v",
    params: { seed: 42 },
    outputs: ["0-0.mp4"],
  }
  assert.equal(batch.exportName(job, "0-0.mp4"), "artifix-wan22-14b-t2v-42-0123abcd-0-0.mp4")
  const jobDir = join(dir, "export-src")
  await rm(jobDir, { recursive: true, force: true })
  await import("node:fs/promises").then((fs) => fs.mkdir(jobDir, { recursive: true }))
  await writeFile(join(jobDir, "0-0.mp4"), "video")
  const out = join(dir, "exports")
  assert.deepEqual((await batch.exportJob(job, jobDir, out)).exported, [
    "artifix-wan22-14b-t2v-42-0123abcd-0-0.mp4",
  ])
  // Never overwrites: the second export skips.
  await writeFile(join(jobDir, "0-0.mp4"), "changed")
  const again = await batch.exportJob(job, jobDir, out)
  assert.equal(again.skipped.length, 1)
  assert.equal(await readFile(join(out, again.skipped[0]), "utf8"), "video")
})

test("config: export folder and in-flight limit", () => {
  const ok = config.localGpuAvailability({ LOCAL_GPU_URL: "http://127.0.0.1:8188", LOCAL_GPU_DATA_DIR: "/d" })
  assert.equal(ok.config.exportDir, join("/d", "exports"))
  assert.equal(ok.config.maxInFlight, 1)
  const custom = config.localGpuAvailability({
    LOCAL_GPU_URL: "http://127.0.0.1:8188",
    LOCAL_GPU_EXPORT_DIR: "/e",
    LOCAL_GPU_MAX_IN_FLIGHT: "9",
  })
  assert.equal(custom.config.exportDir, "/e")
  assert.equal(custom.config.maxInFlight, 4)
})

test("progress: ComfyUI socket messages become per-prompt progress", () => {
  const state = progress.createProgressState()
  const send = (type, data) => state.handle(JSON.stringify({ type, data }))
  send("execution_start", { prompt_id: "p1" })
  send("execution_cached", { prompt_id: "p1", nodes: ["84", "90"] })
  send("executing", { prompt_id: "p1", node: "86" })
  send("progress", { prompt_id: "p1", node: "86", value: 7, max: 20 })
  state.handle(new Uint8Array([1, 2, 3])) // a binary preview frame
  state.handle("not json")
  const p = state.get("p1")
  assert.deepEqual([p.node, p.value, p.max, p.nodesSeen], ["86", 7, 20, 3])
  send("executing", { prompt_id: "p1", node: null })
  assert.equal(state.get("p1").node, null)
  assert.equal(state.get("p1").value, undefined)
  state.forget("p1")
  assert.equal(state.get("p1"), undefined)
})

test("failure messages and output checks", async () => {
  assert.match(
    runnerModule.explainFailure("torch.OutOfMemoryError: CUDA out of memory."),
    /GPU ran out of memory.*--lowvram/
  )
  assert.match(
    runnerModule.explainFailure("Value not in list: lora_name: 'x' not in [...]"),
    /does not have a model, LoRA/
  )
  assert.equal(runnerModule.explainFailure("boom"), "boom")
  assert.match(runnerModule.checkOutputBytes(Buffer.alloc(0), ".png"), /empty/)
  assert.match(runnerModule.checkOutputBytes(Buffer.from("nope"), ".png"), /PNG/)
  assert.match(runnerModule.checkOutputBytes(Buffer.from("00000000xxxx"), ".mp4"), /MP4/)
  const sample = await readFile(new URL("./fixtures/mock-media/sample.mp4", import.meta.url))
  assert.equal(runnerModule.checkOutputBytes(sample, ".mp4"), null)
})

test("verify: a truncated MP4 fails a full decode, the real one passes", async (t) => {
  const ff = await detectFfmpeg()
  if (!ff) return t.skip("ffmpeg not installed")
  const sample = await readFile(new URL("./fixtures/mock-media/sample.mp4", import.meta.url))
  const good = join(dir, "good.mp4")
  const bad = join(dir, "bad.mp4")
  await writeFile(good, sample)
  await writeFile(bad, sample.subarray(0, Math.floor(sample.length / 2)))
  await runFfmpeg(ff.path, runnerModule.verifyVideoArgs(good))
  await assert.rejects(runFfmpeg(ff.path, runnerModule.verifyVideoArgs(bad)))
})

const step = (workflow, prompt) => ({
  index: 0,
  workflow,
  prompt,
  status: "pending",
  outputs: [],
})

function imageJob(store, prompt, extra = {}) {
  return store.add({
    kind: "single",
    workflow: "sdxl-t2i",
    params: wf.resolveParams("sdxl-t2i", { prompt, seed: 1 }),
    steps: [step("sdxl-t2i", prompt)],
    outputs: [],
    labelVisible: false,
    ...extra,
  })
}

async function runUntil(runner, store, id, statuses, max = 20) {
  for (let i = 0; i < max; i++) {
    const job = await store.get(id)
    if (statuses.includes(job.status)) return job
    await runner.tick()
  }
  return store.get(id)
}

test("queue: one prompt in ComfyUI at a time, oldest first", async () => {
  const store = createJobStore(join(dir, "inflight"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => null })
  const a = await imageJob(store, "a")
  const b = await imageJob(store, "b")
  const c3 = await imageJob(store, "c")
  await runner.tick()
  const states = await Promise.all([a, b, c3].map((j) => store.get(j.id)))
  assert.deepEqual(states.map((j) => j.steps[0].status), ["submitted", "pending", "pending"])
  assert.ok(states[0].steps[0].nodeCount > 3)
  for (const job of [a, b, c3]) assert.equal((await runUntil(runner, store, job.id, ["done"])).status, "done")

  const parallel = runnerModule.createRunner({ store, client: c, ffmpeg: async () => null, maxInFlight: 2 })
  const d = await imageJob(store, "d")
  const e = await imageJob(store, "e")
  await parallel.tick()
  assert.deepEqual(
    (await Promise.all([d, e].map((j) => store.get(j.id)))).map((j) => j.steps[0].status),
    ["submitted", "submitted"]
  )
})

test("lost prompt fails instead of running forever; retry runs it again", async () => {
  const store = createJobStore(join(dir, "lost"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => null })
  const job = await imageJob(store, "lost one")
  await runner.tick()
  const promptId = (await store.get(job.id)).steps[0].promptId
  // ComfyUI restarted: the prompt is gone from history and queue.
  mock.state.prompts.delete(promptId)
  mock.state.pending = mock.state.pending.filter((p) => p !== promptId)
  for (let i = 0; i < runnerModule.LOST_AFTER - 1; i++) await runner.tick()
  assert.equal((await store.get(job.id)).status, "running")
  await runner.tick()
  const failed = await store.get(job.id)
  assert.equal(failed.status, "failed")
  assert.equal(failed.error, runnerModule.LOST_PROMPT)
  assert.equal(await runner.retry(job.id), true)
  assert.equal((await runUntil(runner, store, job.id, ["done"])).status, "done")
})

test("GPU out of memory and corrupt outputs fail with a reason", async () => {
  const store = createJobStore(join(dir, "fail"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => null })
  const oom = await imageJob(store, "[mock:oom]")
  const corrupt = await imageJob(store, "[mock:corrupt]")
  const o = await runUntil(runner, store, oom.id, ["failed", "done"])
  assert.equal(o.status, "failed")
  assert.match(o.error, /GPU ran out of memory/)
  const k = await runUntil(runner, store, corrupt.id, ["failed", "done"])
  assert.equal(k.status, "failed")
  assert.match(k.error, /not a valid PNG/)
})

test("video job: real ffmpeg labels and decodes the output", async (t) => {
  const ff = await detectFfmpeg()
  if (!ff) return t.skip("ffmpeg not installed")
  const store = createJobStore(join(dir, "video"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => ff })
  const params = wf.resolveParams("wan22-t2v", { prompt: "an adult woman dancing", seed: 3, upscale1080: false })
  const job = await store.add({
    kind: "single",
    workflow: "wan22-t2v",
    params,
    steps: [step("wan22-t2v", params.prompt)],
    outputs: [],
    labelVisible: false,
  })
  const done = await runUntil(runner, store, job.id, ["done", "failed"])
  assert.equal(done.status, "done", done.error)
  const file = join(store.jobDir(job.id), done.outputs[0])
  const probe = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file], { encoding: "utf8" })
  if (probe.status === 0) assert.ok(Number(probe.stdout.trim()) > 0)
})

test("batch: a failed job never reruns its finished siblings", async () => {
  const store = createJobStore(join(dir, "batch"))
  const c = client.createComfyClient({ url: mock.url })
  const runner = runnerModule.createRunner({ store, client: c, ffmpeg: async () => null })
  const id = "11111111-1111-4111-8111-111111111111"
  const ok = await imageJob(store, "fine", { batch: { id, index: 0, total: 2 } })
  const bad = await imageJob(store, "[mock:error]", { batch: { id, index: 1, total: 2 } })
  await runUntil(runner, store, bad.id, ["failed"])
  const finished = await runUntil(runner, store, ok.id, ["done"])
  const outputs = finished.outputs
  const submittedBefore = mock.state.prompts.size
  assert.equal(await runner.retry(ok.id), false) // done jobs are never requeued
  assert.equal(await runner.retry(bad.id), true)
  await runner.tick()
  assert.equal(mock.state.prompts.size, submittedBefore + 1)
  assert.deepEqual((await store.get(ok.id)).outputs, outputs)
})

test("LoRA library: read-only header inspection and submit checks", async () => {
  const lib = library.createLoraLibrary(join(dir, "lib"))
  const c = client.createComfyClient({ url: mock.url })
  const info = await c.loraInfo("mia_wan14b.safetensors")
  assert.equal(info.source, "artifix")
  const entry = await lib.inspect(c, "mia_wan14b.safetensors")
  assert.deepEqual(
    [entry.detected.architecture, entry.detected.confidence, entry.detected.source],
    ["wan-14b", "shapes", "artifix"]
  )
  // Metadata-only LoRAs and the /view_metadata fallback.
  const meta = await lib.inspect(c, "style_meta_only.safetensors")
  assert.equal(meta.detected.architecture, "sdxl")
  const noNode = await createMockComfy({
    artifixNode: false,
    loras: { "m.safetensors": { metadata: { ss_base_model_version: "flux1" } } },
  }).listen()
  try {
    const fallback = await client.createComfyClient({ url: noNode.url }).loraInfo("m.safetensors")
    assert.deepEqual([fallback.source, fallback.metadata.ss_base_model_version], ["metadata", "flux1"])
    assert.equal(await client.createComfyClient({ url: noNode.url }).loraInfo("none.safetensors"), null)
  } finally {
    await noNode.close()
  }
  await assert.rejects(c.loraInfo("not-there.safetensors"), /LoRA not found/)

  const check = (workflow, names, model) =>
    library.checkLoras({ library: lib, client: c, workflow, model, loras: names.map((name) => ({ name })) })
  // Wan 2.1 14B workflow file: a clean match, no notes.
  assert.deepEqual(
    await check("wan-t2v", ["mia_wan14b.safetensors"], "wan2.1_i2v_14B_fp8.safetensors"),
    { errors: [], warnings: [] }
  )
  const wrong = await check("wan22-14b-i2v", ["mia_sdxl.safetensors", "mystery.safetensors"])
  assert.equal(wrong.errors.length, 1)
  assert.match(wrong.errors[0], /mia_sdxl.*SDXL LoRA and cannot apply to Wan 14B/)
  assert.match(wrong.warnings[0], /mystery.*could not be verified/)
  // Wan 2.1 I2V 14B LoRA on Wan 2.2 14B: allowed with a note.
  const note = await check("wan22-14b-i2v", ["mia_wan14b.safetensors"])
  assert.match(note.warnings[0], /image cross-attention/)
  // The 1.3B workflow running a 14B model file takes 14B LoRAs.
  assert.deepEqual(
    (await check("wan-t2v", ["mia_wan14b.safetensors"], "wan2.1_t2v_14B_fp8.safetensors")).errors,
    []
  )
  // LoRA names go through the minor filter.
  assert.match((await check("sdxl-t2i", ["loli_style.safetensors"])).errors[0], /minor/)
  // The operator's override wins; the LoRA file itself is never touched.
  await lib.upsert("mystery.safetensors", (e) => {
    e.override = "wan-14b"
    e.triggerWords = "mia_person"
  })
  assert.deepEqual((await check("wan22-14b-t2v", ["mystery.safetensors"])).errors, [])
  assert.equal((await lib.get("mystery.safetensors")).triggerWords, "mia_person")
})

test("Artifix ComfyUI node: header read is read-only and validated (Python)", (t) => {
  const py = spawnSync("python3", ["--version"])
  if (py.status !== 0) return t.skip("python3 not installed")
  const result = spawnSync(
    "python3",
    ["-I", "-B", new URL("./python/test_lora_info.py", import.meta.url).pathname],
    { encoding: "utf8" }
  )
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await fn()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return fn()
}

test("progress socket: live sampler steps from ComfyUI; a refused socket retries quietly", async () => {
  const state = progress.createProgressState()
  const conn = progress.connectProgress({ url: mock.url, clientId: "t", state })
  try {
    const c = client.createComfyClient({ url: mock.url })
    // Give the handshake a moment, then run a prompt.
    await new Promise((resolve) => setTimeout(resolve, 200))
    const id = await c.submit(
      wf.buildWorkflow("sdxl-t2i", wf.resolveParams("sdxl-t2i", { prompt: "x" }), "ws"),
      "t"
    )
    await c.history(id) // the mock reports sampler progress on this poll
    const live = await waitFor(() => state.get(id)?.max === 2 && state.get(id))
    assert.deepEqual([live.node, live.value, live.max], ["3", 1, 2])
    await c.history(id)
    assert.equal((await waitFor(() => state.get(id)?.node === null && state.get(id))).node, null)
  } finally {
    conn.close()
  }

  // A proxy refusing the socket: no crash, no recursion, a timer to retry.
  const guarded = await createMockComfy({ token: "s" }).listen()
  const refused = progress.connectProgress({
    url: guarded.url,
    clientId: "t",
    state: progress.createProgressState(),
  })
  await new Promise((resolve) => setTimeout(resolve, 300))
  refused.close()
  await guarded.close()
  // With the token the same proxy accepts it.
  const authed = await createMockComfy({ token: "s" }).listen()
  const ok = progress.createProgressState()
  const withToken = progress.connectProgress({ url: authed.url, token: "s", clientId: "t", state: ok })
  try {
    await new Promise((resolve) => setTimeout(resolve, 200))
    const c = client.createComfyClient({ url: authed.url, token: "s" })
    const id = await c.submit(
      wf.buildWorkflow("sdxl-t2i", wf.resolveParams("sdxl-t2i", { prompt: "x" }), "ws2"),
      "t"
    )
    await c.history(id)
    assert.equal((await waitFor(() => ok.get(id)?.max === 2 && ok.get(id))).value, 1)
  } finally {
    withToken.close()
    await authed.close()
  }
})
