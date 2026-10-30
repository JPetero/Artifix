import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { registerHooks } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"

import {
  createMockComfy,
  mockObjectInfo,
  PNG_1x1,
} from "../scripts/mock-comfyui/mock.mjs"
import { registerTsResolver } from "./catalog-harness.mjs"

// Local GPU mode (decision 13.41): workflow injection, the minor filter,
// attestation, admin + 2FA-only access, the production refusal, the ComfyUI
// client and runner against the mock, labels and long-form stitch planning.

registerTsResolver()
// The signed-in user is a test seam (registered last, so it runs first): a
// pending two-factor session reads as signed out (null), decision 13.37.
const USER_STUB = `data:text/javascript,${encodeURIComponent(
  "export async function getCurrentUser() { return globalThis.__localGpuUser ?? null }"
)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/auth/current-user")
      return { url: USER_STUB, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const wf = await import("../lib/local-gpu/workflows.ts")
const { checkPromptForMinors, MINOR_REFUSAL } =
  await import("../lib/local-gpu/prompt-filter.ts")
const sub = await import("../lib/local-gpu/submission.ts")
const config = await import("../lib/local-gpu/config.ts")
const client = await import("../lib/local-gpu/comfy-client.ts")
const labels = await import("../lib/local-gpu/labels.ts")
const longform = await import("../lib/local-gpu/longform.ts")
const { createJobStore } = await import("../lib/local-gpu/jobs.ts")
const { createRunner } = await import("../lib/local-gpu/runner.ts")
const server = await import("../lib/local-gpu/server.ts")
const chars = await import("../lib/local-gpu/characters.ts")

const ADMIN = {
  id: "64f000000000000000000001",
  email: "a@example.com",
  role: "admin",
  isAdmin: true,
}
const SUPPORT = {
  id: "64f000000000000000000002",
  email: "s@example.com",
  role: "support",
  isAdmin: false,
}

let mock
let dir
before(async () => {
  mock = await createMockComfy({ token: "proxy-secret" }).listen()
  dir = await mkdtemp(join(tmpdir(), "artifix-local-gpu-"))
})
after(async () => {
  await mock?.close()
  if (dir) await rm(dir, { recursive: true, force: true })
})

const params = (id, extra = {}) =>
  wf.resolveParams(id, { prompt: "a lighthouse at dusk", seed: 42, ...extra })

test("workflow injection: typed values, no placeholder left, every template", () => {
  const built = wf.buildWorkflow(
    "sdxl-t2i",
    params("sdxl-t2i", { steps: 30, cfg: 5.5 }),
    "job-1"
  )
  assert.equal(built["3"].inputs.seed, 42)
  assert.equal(built["3"].inputs.steps, 30)
  assert.equal(built["3"].inputs.cfg, 5.5)
  assert.equal(built["6"].inputs.text, "a lighthouse at dusk")
  // Photoreal defaults (13.47): RealVisXL, the SDE sampler and the realism negative.
  assert.equal(built["4"].inputs.ckpt_name, "RealVisXL_V5.0_fp16.safetensors")
  assert.equal(built["3"].inputs.sampler_name, "dpmpp_2m_sde")
  assert.match(built["7"].inputs.text, /plastic skin/)
  assert.equal(built["9"].inputs.filename_prefix, "artifix/job-1")
  assert.equal(built["8"].class_type, "VAEDecodeTiled")
  for (const id of wf.WORKFLOW_IDS) {
    const json = JSON.stringify(
      wf.buildWorkflow(id, params(id, { image: "artifix/in.png" }), "j")
    )
    assert.doesNotMatch(json, /\{\{/, id)
  }
  const flux = wf.buildWorkflow("flux-gguf", params("flux-gguf"), "j")
  assert.equal(flux["1"].inputs.unet_name, "flux1-schnell-Q4_K_S.gguf")
  assert.equal(flux["5"].inputs.guidance, 3.5)
  const wan = wf.buildWorkflow(
    "wan-i2v",
    params("wan-i2v", { image: "artifix/start.png" }),
    "j"
  )
  assert.equal(wan["10"].inputs.image, "artifix/start.png")
  assert.equal(wan["40"], undefined)
  assert.equal(wan["52"].inputs.length, 81)
  assert.throws(
    () =>
      wf.fillTemplate(
        { a: { class_type: "X", inputs: { v: "{{nope}}" } } },
        {}
      ),
    /Missing workflow value: nope/
  )
})

test("params are clamped and file names checked", () => {
  const p = params("wan-t2v", {
    width: 1001,
    height: 476,
    frames: 80,
    steps: 999,
    cfg: -3,
  })
  assert.equal(p.width % 16, 0)
  assert.equal(p.height, 480)
  assert.equal((p.frames - 1) % 4, 0)
  assert.equal(p.steps, 150)
  assert.equal(p.cfg, 0)
  assert.throws(
    () => params("sdxl-t2i", { model: "../../etc/passwd" }),
    /Invalid model/
  )
  assert.throws(
    () => wf.resolveParams("sdxl-faceid", { prompt: "x" }),
    /needs an image/
  )
})

test("LoRA insertion rewires model (and CLIP) links", () => {
  const loras = [
    { name: "my_character.safetensors", strength: 0.7 },
    { name: "skin.safetensors", strength: 0.4 },
  ]
  const sdxl = wf.buildWorkflow(
    "sdxl-faceid",
    params("sdxl-faceid", { image: "f.png", loras }),
    "j"
  )
  assert.equal(sdxl.lora0.class_type, "LoraLoader")
  assert.deepEqual(sdxl.lora0.inputs.model, ["4", 0])
  assert.deepEqual(sdxl.lora1.inputs.model, ["lora0", 0])
  assert.deepEqual(sdxl.lora1.inputs.clip, ["lora0", 1])
  assert.deepEqual(sdxl["11"].inputs.model, ["lora1", 0])
  assert.deepEqual(sdxl["6"].inputs.clip, ["lora1", 1])
  const flux = wf.buildWorkflow(
    "flux-gguf",
    params("flux-gguf", { loras: [{ name: "c.safetensors", strength: 1 }] }),
    "j"
  )
  assert.equal(flux.lora0.class_type, "LoraLoaderModelOnly")
  assert.deepEqual(flux["7"].inputs.model, ["lora0", 0])
  assert.deepEqual(flux["4"].inputs.clip, ["2", 0])
})

test("Wan 2.2 upscales every frame to 1080p before encoding (13.52)", () => {
  const params = wf.resolveParams("wan22-t2v", { prompt: "a lighthouse at dusk" })
  assert.equal(params.upscale1080, true)
  const graph = wf.buildWorkflow("wan22-t2v", params, "job-1")
  const combine = Object.values(graph).find((n) => n.class_type === "VHS_VideoCombine")
  assert.deepEqual(combine.inputs.images, ["up_blend", 0])
  assert.equal(graph.up_frames.class_type, "ArtifixUpscaleFrames")
  assert.equal(graph.up_frames.inputs.long_side, 1920)
  assert.deepEqual(graph.up_frames.inputs.upscale_model, ["up_model", 0])
  assert.equal(graph.up_blend.inputs.blend_factor, 0.7, "30% Real-ESRGAN (13.113)")
  assert.deepEqual(graph.up_blend.inputs.image1, ["up_frames", 0])
  assert.equal(graph.up_model.inputs.model_name, "RealESRGAN_x4plus.pth")
  assert.ok(wf.requiredNodes("wan22-i2v").includes("ArtifixUpscaleFrames"))
  const off = wf.resolveParams("wan22-t2v", { prompt: "x", upscale1080: false })
  assert.equal(wf.buildWorkflow("wan22-t2v", off, "job-2").up_frames, undefined)
  // Image and Wan 2.1 workflows are untouched.
  assert.equal(wf.resolveParams("sdxl-t2i", { prompt: "x" }).upscale1080, false)
  assert.ok(!wf.requiredNodes("wan-t2v").includes("ArtifixUpscaleFrames"))
})

test("smooth motion (13.69): RIFE inputs from object_info, before the upscale (13.115)", async () => {
  const inputs = wf.smoothInputs(mockObjectInfo())
  assert.deepEqual(inputs, {
    ckpt_name: "rife49.pth",
    clear_cache_after_n_frames: 10,
    multiplier: 2,
    fast_mode: false,
    ensemble: true,
    scale_factor: 1,
    dtype: "float32",
    torch_compile: false,
    batch_size: 1,
  })
  // An older pack (no dtype / torch_compile / batch_size) without rife49.
  const old = {
    "RIFE VFI": {
      input: {
        required: {
          ckpt_name: ["COMBO", { options: ["rife47.pth"] }],
          frames: ["IMAGE"],
          multiplier: ["INT", { default: 2, min: 1 }],
          fast_mode: ["BOOLEAN", { default: true }],
        },
      },
    },
  }
  assert.deepEqual(wf.smoothInputs(old), { ckpt_name: "rife47.pth", multiplier: 2, fast_mode: false })
  assert.equal(wf.smoothInputs({}), null)
  const link = structuredClone(old)
  link["RIFE VFI"].input.required.mask = ["MASK"]
  assert.equal(wf.smoothInputs(link), null)

  const params = wf.resolveParams("wan22-14b-i2v-lightning", { prompt: "x", image: "a.png", smooth: inputs })
  assert.equal(wf.outputFps(params), 32)
  const graph = wf.buildWorkflow("wan22-14b-i2v-lightning", params, "job-s")
  const combine = Object.values(graph).find((n) => n.class_type === "VHS_VideoCombine")
  assert.equal(graph.smooth.class_type, "RIFE VFI")
  // New frames at the render size, then the upscale (13.115).
  assert.deepEqual(graph.smooth.inputs.frames, ["87", 0])
  assert.deepEqual(graph.up_frames.inputs.image, ["smooth", 0])
  assert.deepEqual(graph.up_blend.inputs.image2, ["smooth", 0])
  assert.equal(graph.smooth.inputs.ckpt_name, "rife49.pth")
  assert.deepEqual(combine.inputs.images, ["up_blend", 0])
  assert.equal(combine.inputs.frame_rate, 32)
  // Without the upscale it takes the decoded frames.
  const raw = wf.buildWorkflow("wan22-t2v", wf.resolveParams("wan22-t2v", { prompt: "x", smooth: inputs, upscale1080: false }), "j")
  const rawCombine = Object.values(raw).find((n) => n.class_type === "VHS_VideoCombine")
  assert.deepEqual(rawCombine.inputs.images, ["smooth", 0])
  assert.notDeepEqual(raw.smooth.inputs.frames, ["up_blend", 0])
  assert.equal(rawCombine.inputs.frame_rate, 48)
  // Off by default; never on images; multiplier pinned; bad values refused.
  assert.equal(wf.resolveParams("wan22-t2v", { prompt: "x" }).smooth, undefined)
  assert.equal(wf.outputFps(wf.resolveParams("wan22-t2v", { prompt: "x" })), 24)
  assert.equal(wf.resolveParams("z-image", { prompt: "x", smooth: inputs }).smooth, undefined)
  assert.equal(wf.resolveParams("wan22-t2v", { prompt: "x", smooth: { ...inputs, multiplier: 8 } }).smooth.multiplier, 2)
  assert.throws(() => wf.resolveParams("wan22-t2v", { prompt: "x", smooth: { ckpt_name: "../x.pth" } }), /smoothing/)
  assert.throws(() => wf.resolveParams("wan22-t2v", { prompt: "x", smooth: { frames: ["8", 0] } }), /smoothing/)
  assert.throws(() => wf.resolveParams("wan22-t2v", { prompt: "x", smooth: "on" }), /smoothing/)
  // Optional: a missing RIFE node never blocks a workflow.
  assert.ok(!wf.requiredNodes("wan22-t2v").includes("RIFE VFI"))
  assert.equal(wf.CUSTOM_NODE_PACKS["RIFE VFI"].pack, "ComfyUI-Frame-Interpolation")
})

test("MiniMax H3: its frame grid, sizes, sound and 1080p (13.53)", () => {
  const p = wf.resolveParams("minimax-h3-t2v", { prompt: "x" })
  assert.deepEqual([p.width, p.height, p.frames, p.fps, p.steps], [1344, 768, 124, 24, 20])
  assert.equal(p.sampler, "res_multistep")
  // Frames snap to the model's 17k+5 grid, up to 362 (~15 s).
  assert.equal(wf.resolveParams("minimax-h3-t2v", { prompt: "x", frames: 130 }).frames, 124)
  assert.equal(wf.resolveParams("minimax-h3-t2v", { prompt: "x", frames: 999 }).frames, 362)
  // Wan keeps its own 4n+1 rule.
  assert.equal(wf.resolveParams("wan22-t2v", { prompt: "x", frames: 120 }).frames, 121)
  const g = wf.buildWorkflow("minimax-h3-i2v", wf.resolveParams("minimax-h3-i2v", { prompt: "x", image: "start.png" }), "j")
  const h3 = Object.values(g).find((n) => n.class_type === "MiniMaxH3ImageToVideo")
  assert.equal(h3.inputs.length, 124)
  assert.deepEqual(h3.inputs.first_frame, ["14", 0])
  const combine = Object.values(g).find((n) => n.class_type === "VHS_VideoCombine")
  assert.deepEqual(combine.inputs.audio, ["12", 0])
  assert.deepEqual(combine.inputs.images, ["up_blend", 0])
  assert.ok(wf.WORKFLOWS["minimax-h3-t2v"].label.includes("MiniMax H3"))
  // Missing model files give a download message; listed files clear it.
  assert.equal(wf.missingFiles("minimax-h3-t2v", {}).missing.length, 4)
  assert.match(wf.missingFiles("minimax-h3-t2v", {}).message, /huggingface\.co\/Comfy-Org\/MiniMax-H3/)
  const listed = (input, files) => ({ input: { required: { [input]: [files] } } })
  const info = {
    UNETLoader: listed("unet_name", ["minimax_h3_fl2va_pruned_int8_convrot.safetensors"]),
    CLIPLoader: listed("clip_name", ["qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"]),
    VAELoader: listed("vae_name", ["minimax_h3_video_vae_int8_convrot.safetensors", "minimax_h3_audio_vae_fp32.safetensors"]),
  }
  assert.equal(wf.missingFiles("minimax-h3-t2v", info).message, undefined)
  assert.equal(wf.missingFiles("wan22-t2v", {}).message, undefined)
})

test("long-form plans per family: Wan 2.2, H3 or Wan 2.1", async () => {
  const lf = await import("../lib/local-gpu/longform.ts")
  const plan = (family) => lf.planLongForm({ clips: 3, prompts: ["a"], frames: 124, fps: 24, crossfade: 0, startImage: false, family }).clips.map((c) => c.workflow)
  assert.deepEqual(plan("h3"), ["minimax-h3-t2v", "minimax-h3-i2v", "minimax-h3-i2v"])
  assert.deepEqual(plan("wan22"), ["wan22-t2v", "wan22-i2v", "wan22-i2v"])
  assert.deepEqual(plan(undefined), ["wan-t2v", "wan-i2v", "wan-i2v"])
  assert.equal(lf.isLongFormFamily("h3"), true)
  assert.equal(lf.isLongFormFamily("sora"), false)
  assert.equal(lf.planLongForm({ clips: 999, prompts: ["a"], frames: 121, fps: 24, crossfade: 0, startImage: false }).clips.length, 240)
})

test("missing custom nodes produce a setup message", () => {
  const available = new Set(
    Object.keys(mockObjectInfo({ missing: ["UnetLoaderGGUF"] }))
  )
  const result = wf.missingNodes("flux-gguf", available)
  assert.deepEqual(result.missing, ["UnetLoaderGGUF"])
  assert.match(result.message, /ComfyUI-GGUF/)
  assert.deepEqual(wf.missingNodes("sdxl-t2i", available).missing, [])
})

test("minor filter blocks", () => {
  for (const prompt of [
    "a 15 year old girl on a beach",
    "15-year-old",
    "sixteen-year-old model",
    "16yo",
    "teen in a bedroom",
    "Teenager, portrait",
    "loli",
    "underage",
    "a child playing",
    "kids",
    "schoolgirl uniform",
    "girl, 14",
    "age 12",
    "aged: 13",
    "a petite 17f",
    "young-girl",
    "pre-teen",
  ])
    assert.deepEqual(
      checkPromptForMinors(prompt),
      { ok: false, reason: MINOR_REFUSAL },
      prompt
    )
})

test("minor filter allows adult prompts", () => {
  for (const prompt of [
    "a 25 year old woman, portrait, 85mm",
    "1girl, solo, adult woman, office",
    "two women walking in Paris",
    "18 year old woman, graduation",
    "portrait of a man in his 40s",
    "1990s film photo, steps 15",
    "cinematic landscape, golden hour",
    "a mature businesswoman at her desk",
  ])
    assert.deepEqual(checkPromptForMinors(prompt), { ok: true }, prompt)
})

test("attestation is required for every image upload; prompts are filtered server-side", () => {
  const base = {
    workflow: "sdxl-faceid",
    prompts: ["adult woman, studio portrait"],
  }
  assert.equal(
    sub.validateSubmission({ ...base, hasImage: true, attested: false }),
    sub.ATTESTATION_REQUIRED
  )
  assert.equal(
    sub.validateSubmission({ ...base, hasImage: false, attested: true }),
    "This workflow needs an image upload."
  )
  assert.equal(
    sub.validateSubmission({ ...base, hasImage: true, attested: true }),
    null
  )
  assert.equal(
    sub.validateSubmission({
      workflow: "sdxl-t2i",
      prompts: ["ok", "a teen"],
      hasImage: false,
      attested: false,
    }),
    MINOR_REFUSAL
  )
  const record = sub.attestationRecord(
    "admin",
    "u.png",
    new Date("2026-10-26T01:02:03Z")
  )
  assert.equal(record.statement, sub.ATTESTATION_STATEMENT)
  assert.equal(record.acceptedAt, "2026-10-26T01:02:03.000Z")
})

test("refused in production and without LOCAL_GPU_URL", () => {
  assert.deepEqual(
    config.localGpuAvailability({
      NODE_ENV: "production",
      LOCAL_GPU_URL: "http://127.0.0.1:8188",
    }),
    { ok: false, reason: "production" }
  )
  assert.deepEqual(config.localGpuAvailability({ NODE_ENV: "development" }), {
    ok: false,
    reason: "unconfigured",
  })
  assert.deepEqual(config.localGpuAvailability({ LOCAL_GPU_URL: "ftp://x" }), {
    ok: false,
    reason: "invalid-url",
  })
  const ok = config.localGpuAvailability({
    LOCAL_GPU_URL: "https://gpu.example.com/",
    LOCAL_GPU_TOKEN: " t ",
    LOCAL_GPU_DATA_DIR: dir,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.config.url, "https://gpu.example.com")
  assert.equal(ok.config.token, "t")
})

test("admin with verified 2FA only", async (t) => {
  const available = { ok: true, config: { url: mock.url, dataDir: dir } }
  assert.equal(server.decideLocalGpuAccess(null, available).status, 404)
  assert.equal(server.decideLocalGpuAccess(SUPPORT, available).status, 404)
  assert.equal(
    server.decideLocalGpuAccess({ ...ADMIN, role: "user" }, available).status,
    404
  )
  const prod = server.decideLocalGpuAccess(ADMIN, {
    ok: false,
    reason: "production",
  })
  assert.equal(prod.status, 503)
  assert.match(prod.message, /production/)
  assert.equal(server.decideLocalGpuAccess(ADMIN, available).ok, true)

  // The real guard: getAdmin() over the current user.
  const saved = {
    url: process.env.LOCAL_GPU_URL,
    dir: process.env.LOCAL_GPU_DATA_DIR,
  }
  process.env.LOCAL_GPU_URL = mock.url
  process.env.LOCAL_GPU_DATA_DIR = dir
  t.after(() => {
    delete globalThis.__localGpuUser
    if (saved.url === undefined) delete process.env.LOCAL_GPU_URL
    else process.env.LOCAL_GPU_URL = saved.url
    if (saved.dir === undefined) delete process.env.LOCAL_GPU_DATA_DIR
    else process.env.LOCAL_GPU_DATA_DIR = saved.dir
  })
  globalThis.__localGpuUser = null // signed out, or a session still waiting for its 2FA code
  assert.equal((await server.localGpuAccess()).status, 404)
  globalThis.__localGpuUser = SUPPORT
  assert.equal((await server.localGpuAccess()).status, 404)
  globalThis.__localGpuUser = ADMIN
  assert.equal((await server.localGpuAccess()).ok, true)
})

test("ComfyUI client against the mock: stats, models, upload, submit, history, view", async () => {
  const c = client.createComfyClient({ url: mock.url, token: "proxy-secret" })
  const stats = await c.systemStats()
  assert.match(stats.devices[0].name, /RTX 4060/)
  const models = client.modelLists(await c.objectInfo())
  assert.deepEqual(models.loras, ["my_character.safetensors"])
  assert.ok(models.unets.includes("wan2.1_fun_inp_1.3B_bf16.safetensors"))
  assert.ok(models.gguf.includes("flux1-schnell-Q4_K_S.gguf"))
  assert.equal(await c.uploadImage(PNG_1x1, "face.png"), "artifix/face.png")
  const id = await c.submit(
    wf.buildWorkflow("sdxl-t2i", params("sdxl-t2i"), "job-2"),
    "test"
  )
  assert.equal(await c.history(id), null)
  const entry = await c.history(id)
  const files = client.historyFiles(entry)
  assert.equal(files.length, 1)
  assert.deepEqual(await c.view(files[0]), PNG_1x1)
  assert.ok(
    mock.state.requests.every((r) => r.authorization === "Bearer proxy-secret")
  )
  await assert.rejects(
    client.createComfyClient({ url: mock.url, token: "wrong" }).systemStats(),
    /LOCAL_GPU_TOKEN/
  )
  await assert.rejects(
    client
      .createComfyClient({ url: "http://127.0.0.1:9", timeoutMs: 2000 })
      .systemStats(),
    /Cannot reach ComfyUI/
  )
  await assert.rejects(
    c.submit({ 1: { class_type: "NopeNode", inputs: {} } }, "t"),
    /NopeNode does not exist/
  )
})

test("runner: a job runs to a labeled local PNG; cancel and retry", async () => {
  const store = createJobStore(join(dir, "runner"))
  const c = client.createComfyClient({ url: mock.url, token: "proxy-secret" })
  const runner = createRunner({ store, client: c, ffmpeg: async () => null })
  const step = (workflow, prompt) => ({
    index: 0,
    workflow,
    prompt,
    status: "pending",
    outputs: [],
  })
  const job = await store.add({
    kind: "single",
    workflow: "sdxl-t2i",
    params: params("sdxl-t2i"),
    steps: [step("sdxl-t2i", "a lighthouse")],
    outputs: [],
    labelVisible: true,
  })
  for (let i = 0; i < 5 && (await store.get(job.id)).status !== "done"; i++)
    await runner.tick()
  const done = await store.get(job.id)
  assert.equal(done.status, "done")
  assert.equal(done.labelDrawn, false) // no ffmpeg here: metadata label only
  const png = await readFile(join(store.jobDir(job.id), done.outputs[0]))
  assert.match(labels.readPngText(png).Comment, /AI-generated/)

  const second = await store.add({
    kind: "single",
    workflow: "sdxl-t2i",
    params: params("sdxl-t2i"),
    steps: [step("sdxl-t2i", "x")],
    outputs: [],
    labelVisible: false,
  })
  await runner.tick() // submits
  const promptId = (await store.get(second.id)).steps[0].promptId
  assert.ok(promptId)
  assert.equal(await runner.cancel(second.id), true)
  assert.equal((await store.get(second.id)).status, "canceled")
  assert.equal(mock.state.prompts.get(promptId).interrupted, true)
  assert.equal(await runner.retry(second.id), true)
  const retried = await store.get(second.id)
  assert.equal(retried.status, "queued")
  assert.equal(retried.steps[0].status, "pending")

  const failing = await store.add({
    kind: "single",
    workflow: "sdxl-t2i",
    params: params("sdxl-t2i"),
    steps: [step("sdxl-t2i", "[mock:error]")],
    outputs: [],
    labelVisible: false,
  })
  // One prompt in ComfyUI at a time (13.65): the requeued job runs first.
  for (let i = 0; i < 10 && (await store.get(failing.id)).status !== "failed"; i++)
    await runner.tick()
  const failed = await store.get(failing.id)
  assert.equal(failed.status, "failed")
  assert.match(failed.error, /mock failure/)
})

test("PNG tEXt label round-trips", () => {
  const out = labels.addPngText(PNG_1x1, labels.PNG_LABEL_ENTRIES)
  assert.deepEqual(out.subarray(0, 8), PNG_1x1.subarray(0, 8))
  assert.equal(labels.readPngText(out).Disclaimer, "AI-generated")
  assert.throws(() => labels.addPngText(Buffer.from("nope"), {}))
})

test("long-form planning and stitch arguments", () => {
  const plan = longform.planLongForm({
    clips: 4,
    prompts: ["walks in", "", "sits down"],
    frames: 81,
    fps: 16,
    crossfade: 0.5,
    startImage: false,
  })
  assert.deepEqual(
    plan.clips.map((c) => c.workflow),
    ["wan-t2v", "wan-i2v", "wan-i2v", "wan-i2v"]
  )
  assert.deepEqual(
    plan.clips.map((c) => c.start),
    ["none", "previous-clip", "previous-clip", "previous-clip"]
  )
  assert.deepEqual(
    plan.clips.map((c) => c.prompt),
    ["walks in", "sits down", "sits down", "sits down"]
  )
  assert.equal(plan.totalSeconds, 18.75)
  const withImage = longform.planLongForm({
    clips: 2,
    prompts: ["x"],
    frames: 81,
    fps: 16,
    crossfade: 0,
    startImage: true,
  })
  assert.equal(withImage.clips[0].start, "upload")
  assert.equal(withImage.clips[0].workflow, "wan-i2v")
  assert.equal(
    longform.planLongForm({
      clips: 999,
      prompts: ["x"],
      frames: 81,
      fps: 16,
      crossfade: 9,
      startImage: false,
    }).clips.length,
    longform.MAX_CLIPS
  )
  assert.throws(() =>
    longform.planLongForm({
      clips: 2,
      prompts: [" "],
      frames: 81,
      fps: 16,
      crossfade: 0,
      startImage: false,
    })
  )

  const files = ["a.mp4", "b.mp4", "c.mp4"]
  const fade = longform.stitchArgs({
    files,
    out: "o.mp4",
    clipSeconds: plan.clipSeconds,
    crossfade: 0.5,
    label: true,
    fontFile: "C:\\Windows\\Fonts\\arial.ttf",
  })
  const graph = fade[fade.indexOf("-filter_complex") + 1]
  assert.match(
    graph,
    /\[0:v\]\[1:v\]xfade=transition=fade:duration=0\.5:offset=4\.563\[x1\]/
  )
  assert.match(
    graph,
    /\[x1\]\[2:v\]xfade=transition=fade:duration=0\.5:offset=9\.125\[joined\]/
  )
  assert.match(
    graph,
    /drawtext=fontfile='C\\:\/Windows\/Fonts\/arial\.ttf':text='AI-generated'/
  )
  assert.ok(fade.includes("comment=" + labels.AI_LABEL_DETAIL))
  const cut = longform.stitchArgs({
    files,
    out: "o.mp4",
    clipSeconds: 5,
    crossfade: 0,
    label: false,
  })
  assert.match(
    cut[cut.indexOf("-filter_complex") + 1],
    /concat=n=3:v=1:a=0\[joined\];\[joined\]null\[v\]/
  )
  assert.equal(cut.at(-1), "o.mp4")
})

test("FaceDetailer pass: inserted before SaveImage for SDXL, never for Flux/Wan", () => {
  const p = params("sdxl-t2i", {
    faceDetail: true,
    loras: [{ name: "c.safetensors", strength: 0.8 }],
  })
  assert.equal(p.faceDetail, true)
  const built = wf.buildWorkflow("sdxl-t2i", p, "j")
  assert.equal(built.fd.class_type, "FaceDetailer")
  assert.deepEqual(built.fd.inputs.image, ["8", 0])
  assert.deepEqual(built.fd.inputs.model, ["lora0", 0])
  assert.deepEqual(built.fd.inputs.clip, ["lora0", 1])
  assert.deepEqual(built.fd.inputs.vae, ["4", 2])
  assert.deepEqual(built.fd.inputs.bbox_detector, ["fd_detector", 0])
  assert.deepEqual(built["9"].inputs.images, ["fd", 0])
  assert.equal(params("flux-gguf", { faceDetail: true }).faceDetail, false)
  assert.equal(
    wf.buildWorkflow("sdxl-t2i", params("sdxl-t2i"), "j").fd,
    undefined
  )
  const available = new Set(
    Object.keys(mockObjectInfo({ missing: ["FaceDetailer"] }))
  )
  assert.ok(wf.FACE_DETAIL_NODES.some((n) => !available.has(n)))
})

test("character presets: stored locally, applied per model family, seed policy", async () => {
  const store = chars.createCharacterStore(join(dir, "chars"))
  assert.deepEqual(
    chars.parseLoraLines("mia.safetensors:0.9\nskin.safetensors"),
    [
      { name: "mia.safetensors", strength: 0.9 },
      { name: "skin.safetensors", strength: 0.8 },
    ]
  )
  const face = {
    comfyImage: "artifix/face.png",
    attestation: sub.attestationRecord("a", "face.png"),
  }
  const mia = await store.add({
    name: "Mia",
    modelSource: "checkpoints",
    model: "juggernautXL_v9.safetensors",
    loras: [{ name: "mia.safetensors", strength: 0.9 }],
    face,
    prompt: "mia_character, adult woman",
    negative: "cartoon",
    seed: { mode: "variations", seed: 1000, count: 4 },
    steps: 32,
  })
  assert.equal((await store.list()).length, 1)
  const sdxl = chars.applyCharacter(
    mia,
    "sdxl-faceid",
    { prompt: "in a cafe", negative: "blurry" },
    () => 3
  )
  assert.equal(sdxl.faceUsed, true)
  assert.equal(sdxl.params.image, "artifix/face.png")
  assert.equal(sdxl.params.prompt, "mia_character, adult woman, in a cafe")
  assert.equal(sdxl.params.negative, "cartoon, blurry")
  assert.equal(sdxl.params.seed, 1003)
  assert.equal(sdxl.params.model, "juggernautXL_v9.safetensors")
  assert.equal(sdxl.params.steps, 32)
  assert.deepEqual(sdxl.params.loras, [
    { name: "mia.safetensors", strength: 0.9 },
  ])
  // Another family (Wan): prompts and seed apply; the SDXL model and LoRAs do not.
  const wan = chars.applyCharacter(mia, "wan-i2v", { prompt: "walks" }, () => 0)
  assert.equal(wan.params.model, undefined)
  assert.equal(wan.params.loras, undefined)
  assert.equal(wan.faceUsed, false)
  assert.equal(chars.seedFor({ mode: "fixed", seed: 7 }), 7)
  assert.equal(await store.remove(mia.id), true)
  assert.deepEqual(await store.list(), [])
})

test("batch: a failed variation is skipped, the rest finish, retry redoes only it (13.60)", async () => {
  const store = createJobStore(join(dir, "batch"))
  const c = client.createComfyClient({ url: mock.url, token: "proxy-secret" })
  const runner = createRunner({ store, client: c, ffmpeg: async () => null })
  const step = (index, prompt) => ({ index, workflow: "sdxl-t2i", prompt, seed: 100 + index * 7919, status: "pending", outputs: [] })
  const job = await store.add({
    kind: "batch",
    workflow: "sdxl-t2i",
    params: params("sdxl-t2i"),
    steps: [step(0, "cafe photo"), step(1, "beach photo [mock:error]"), step(2, "gym photo")],
    outputs: [],
    labelVisible: false,
  })
  for (let i = 0; i < 20 && ["queued", "running"].includes((await store.get(job.id)).status); i++) await runner.tick()
  const ended = await store.get(job.id)
  assert.equal(ended.status, "failed")
  assert.match(ended.error, /1 of 3 variations failed/)
  assert.deepEqual(ended.steps.map((s) => s.status), ["done", "failed", "done"])
  assert.equal(ended.outputs.length, 2, "both good variations are kept")
  // Each variation used its own seed.
  const seeds = [...mock.state.prompts.values()].map((p) => JSON.stringify(p.prompt)).filter((p) => /photo/.test(p))
  assert.ok(seeds.some((p) => p.includes('"seed":100')) && seeds.some((p) => p.includes(`"seed":${100 + 2 * 7919}`)))

  const before = ended.steps[0].outputs[0]
  assert.equal(await runner.retry(job.id), true)
  const retried = await store.get(job.id)
  assert.deepEqual(retried.steps.map((s) => s.status), ["done", "pending", "done"], "finished variations are not redone")
  assert.equal(retried.steps[0].outputs[0], before)
})

test("LoRA compatibility: families from names, clear message on a mismatch (13.60)", () => {
  assert.equal(wf.loraFamily("maya_zimage_v1.safetensors"), "zimage")
  assert.equal(wf.loraFamily("wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors"), "wan22-14b")
  assert.equal(wf.loraFamily("RealVisXL_detail.safetensors"), "sdxl")
  assert.equal(wf.loraFamily("my_style.safetensors"), null)
  assert.equal(wf.loraMismatch("z-image", "maya_zimage_v1.safetensors"), null)
  assert.equal(wf.loraMismatch("z-image", "my_style.safetensors"), null, "unknown names are allowed")
  assert.match(wf.loraMismatch("wan22-14b-i2v", "maya_zimage_v1.safetensors"), /Z-Image LoRA; it does not work with Wan 2\.2 14B\. For a video of this character, make the photo with Z-Image/)
  assert.match(wf.loraMismatch("sdxl-t2i", "flux_skin.safetensors"), /Flux LoRA; it does not work with SDXL/)
  for (const id of wf.WORKFLOW_IDS) assert.ok(id in wf.WORKFLOW_FAMILY, `${id} has a family`)
})

test("Krea 2 Turbo: 8 steps at CFG 1, its own model files, Krea LoRAs only", () => {
  const params = wf.resolveParams("krea2", { prompt: "a cafe at dusk" })
  assert.equal(params.steps, 8)
  assert.equal(params.cfg, 1)
  const graph = wf.buildWorkflow("krea2", params, "j1")
  assert.equal(graph["10"].inputs.unet_name, "krea2_turbo_fp8_scaled.safetensors")
  assert.equal(graph["11"].inputs.type, "krea2")
  assert.equal(graph["6"].inputs.text, "a cafe at dusk")
  assert.equal(wf.WORKFLOW_FAMILY.krea2, "krea2")
  assert.equal(wf.loraFamily("maya_krea2_v1.safetensors"), "krea2")
  assert.ok(wf.loraMismatch("krea2", "maya_zimage_v1.safetensors"))
})

test("queue (13.87): pause holds new work, waiting jobs move, running ones don't", async () => {
  const store = createJobStore(join(dir, "queue"))
  const c = client.createComfyClient({ url: mock.url, token: "proxy-secret" })
  let paused = true
  const runner = createRunner({ store, client: c, ffmpeg: async () => null, paused: () => paused })
  const add = (prompt) =>
    store.add({
      kind: "single",
      workflow: "sdxl-t2i",
      params: params("sdxl-t2i"),
      steps: [{ index: 0, workflow: "sdxl-t2i", prompt, status: "pending", outputs: [] }],
      outputs: [],
      labelVisible: true,
    })
  const a = await add("first")
  await new Promise((r) => setTimeout(r, 5))
  const b = await add("second")
  await runner.tick()
  assert.equal((await store.get(a.id)).status, "queued", "paused: nothing starts")

  assert.equal(await runner.move(b.id, -1), true)
  assert.equal(await runner.move(b.id, -1), false, "already first")
  const { runOrder } = await import("../lib/local-gpu/jobs.ts")
  assert.deepEqual(runOrder(await store.list()).map((j) => j.id), [b.id, a.id])

  paused = false
  await runner.tick()
  assert.notEqual((await store.get(b.id)).steps[0].status, "pending", "the moved job starts first")
  assert.equal((await store.get(a.id)).steps[0].status, "pending")
  assert.equal(await runner.move(b.id, 1), false, "a started job keeps its place")
  for (let i = 0; i < 10 && (await store.get(a.id)).status !== "done"; i++) await runner.tick()
  assert.equal((await store.get(a.id)).status, "done")
})

test("HD video and core smoothing (13.88): FILM, then SeedVR2 (13.115)", async () => {
  const info = {
    FrameInterpolate: { input: { required: {} } },
    FrameInterpolationModelLoader: { input: { required: { model_name: ["COMBO", { options: ["film_net_fp16.safetensors"] }] } } },
    UNETLoader: { input: { required: { unet_name: [["seedvr2_3b_int8_convrot.safetensors"]] } } },
    VAELoader: { input: { required: { vae_name: [["seedvr2_ema_vae_fp16.safetensors"]] } } },
    ...Object.fromEntries(wf.HD_NODES.map((n) => [n, { input: { required: {} } }])),
  }
  assert.equal(wf.hdReady(info), true)
  assert.equal(wf.hdReady({ ...info, SeedVR2Conditioning: undefined }), false)
  const smooth = wf.smoothInputs(info)
  assert.deepEqual(smooth, { core_model: "film_net_fp16.safetensors", multiplier: 2 })

  const params = wf.resolveParams("wan22-i2v", { prompt: "x", image: "a.png", hd: true, smooth })
  assert.equal(params.upscale1080, false)
  const graph = wf.buildWorkflow("wan22-i2v", params, "job-hd")
  const combine = Object.values(graph).find((n) => n.class_type === "VHS_VideoCombine")
  assert.equal(graph.up_frames, undefined)
  assert.equal(graph.hd_resize.inputs["resize_type.longer_size"], 1920)
  assert.notDeepEqual(graph.smooth.inputs.images, ["hd_post", 0])
  assert.equal(graph.smooth.class_type, "FrameInterpolate")
  assert.deepEqual(combine.inputs.images, ["hd_post", 0])
  assert.ok(JSON.stringify(graph).includes('["smooth",0]'), "SeedVR2 reads the smoothed frames")
  // Images (13.89): in place of the refine pass, at twice the size.
  const img = wf.resolveParams("z-image", { prompt: "x", hd: true, width: 896, height: 1152 })
  assert.equal(img.refine, false)
  const still = wf.buildWorkflow("z-image", img, "job-img")
  const save = Object.values(still).find((n) => n.class_type === "SaveImage")
  assert.deepEqual(save.inputs.images, ["hd_post", 0])
  assert.equal(still.hd_post.inputs.color_correction_method, "wavelet")
  assert.equal(still.hd_resize.inputs["resize_type.longer_size"], 2304)
})
