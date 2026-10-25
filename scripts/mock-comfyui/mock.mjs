/**
 * A tiny mock ComfyUI server for tests and UI work without a GPU (decision
 * 13.41). It speaks the subset of ComfyUI's HTTP API that Local GPU mode
 * uses: GET /system_stats, GET /object_info, POST /prompt,
 * GET /history/{id}, GET /view, POST /upload/image, GET|POST /queue,
 * POST /interrupt. A prompt finishes on the second /history poll with a
 * 1x1 PNG (SaveImage) or a small MP4 (VHS_VideoCombine).
 *
 *   const mock = createMockComfy({ token: "secret" })
 *   await mock.listen()   // mock.url === "http://127.0.0.1:<port>"
 *   ...
 *   await mock.close()
 */
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"

export const DEFAULT_PORT = 8189

export const PNG_1x1 = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c636000010000050001" +
    "0d0a2db40000000049454e44ae426082",
  "hex"
)

let sampleMp4
function mp4Bytes() {
  try {
    sampleMp4 ??= readFileSync(new URL("../../tests/fixtures/mock-media/sample.mp4", import.meta.url))
  } catch {
    sampleMp4 = Buffer.from("00000018667479706d703432", "hex")
  }
  return sampleMp4
}

const COMBO = (values) => [values, {}]

/** The node classes the mock knows, with the combos the selectors read. */
export function mockObjectInfo({ missing = [] } = {}) {
  const info = {
    CheckpointLoaderSimple: { input: { required: { ckpt_name: COMBO(["sd_xl_base_1.0.safetensors", "juggernautXL_v9.safetensors"]) } } },
    LoraLoader: { input: { required: { lora_name: COMBO(["my_character.safetensors"]) } } },
    LoraLoaderModelOnly: { input: { required: { lora_name: COMBO(["my_character.safetensors"]) } } },
    // The newer combo format: ["COMBO", { options }].
    UNETLoader: { input: { required: { unet_name: ["COMBO", { options: ["wan2.1_t2v_1.3B_fp16.safetensors", "wan2.1_fun_inp_1.3B_bf16.safetensors"] }] } } },
    UnetLoaderGGUF: { input: { required: { unet_name: COMBO(["flux1-schnell-Q4_K_S.gguf", "flux1-dev-Q5_K_S.gguf"]) } } },
    UpscaleModelLoader: { input: { required: { model_name: COMBO(["RealESRGAN_x4plus.pth"]) } } },
  }
  for (const name of [
    "EmptyLatentImage", "CLIPTextEncode", "KSampler", "LatentUpscaleBy", "VAEDecodeTiled", "VAEEncodeTiled", "SaveImage", "LoadImage",
    "IPAdapterUnifiedLoaderFaceID", "IPAdapterFaceID", "DualCLIPLoader", "VAELoader", "FluxGuidance", "ConditioningZeroOut",
    "EmptySD3LatentImage", "CLIPLoader", "ModelSamplingSD3", "EmptyHunyuanLatentVideo", "VHS_VideoCombine", "CLIPVisionLoader",
    "CLIPVisionEncode", "WanFunInpaintToVideo", "UltimateSDUpscale",
  ])
    info[name] ??= { input: { required: {} } }
  for (const name of missing) delete info[name]
  return info
}

export function createMockComfy(options = {}) {
  const state = {
    prompts: new Map(), // id -> { prompt, polls, interrupted }
    uploads: new Map(), // name -> bytes
    files: new Map(), // filename -> bytes
    requests: [],
    pending: [],
  }
  const objectInfo = mockObjectInfo({ missing: options.missing })

  function send(res, status, body, type = "application/json") {
    res.writeHead(status, { "Content-Type": type })
    res.end(type === "application/json" ? JSON.stringify(body) : body)
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://mock")
    state.requests.push({ method: req.method, path: url.pathname, authorization: req.headers.authorization })
    if (options.token && req.headers.authorization !== `Bearer ${options.token}`) return send(res, 401, { error: "unauthorized" })
    const request = new Request(`http://mock${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : req,
      duplex: "half",
    })

    if (req.method === "GET" && url.pathname === "/system_stats")
      return send(res, 200, {
        system: { os: "nt", comfyui_version: "mock", ram_total: 32 * 1024 ** 3, ram_free: 20 * 1024 ** 3 },
        devices: [{ name: "cuda:0 NVIDIA GeForce RTX 4060 Laptop GPU : cudaMallocAsync", type: "cuda", index: 0, vram_total: 8 * 1024 ** 3, vram_free: 7 * 1024 ** 3 }],
      })
    if (req.method === "GET" && url.pathname === "/object_info") return send(res, 200, objectInfo)
    if (req.method === "POST" && url.pathname === "/prompt") {
      const body = await request.json().catch(() => null)
      const prompt = body?.prompt
      if (!prompt || typeof prompt !== "object") return send(res, 400, { error: { message: "no prompt" }, node_errors: {} })
      const unknown = Object.values(prompt).map((n) => n.class_type).filter((c) => !objectInfo[c])
      if (unknown.length)
        return send(res, 400, { error: { message: `Cannot execute because node ${unknown[0]} does not exist.` }, node_errors: {} })
      const id = randomUUID()
      state.prompts.set(id, { prompt, polls: 0, clientId: body.client_id })
      state.pending.push(id)
      return send(res, 200, { prompt_id: id, number: state.prompts.size, node_errors: {} })
    }
    if (req.method === "GET" && url.pathname.startsWith("/history/")) {
      const id = decodeURIComponent(url.pathname.slice("/history/".length))
      const entry = state.prompts.get(id)
      if (!entry || entry.interrupted) return send(res, 200, {})
      entry.polls += 1
      if (entry.polls < 2) return send(res, 200, {})
      state.pending = state.pending.filter((p) => p !== id)
      const outputs = {}
      for (const [nodeId, node] of Object.entries(entry.prompt)) {
        const prefix = String(node.inputs.filename_prefix ?? "out").replace(/[^\w-]/g, "_")
        if (node.class_type === "SaveImage") {
          const filename = `${prefix}_00001_.png`
          state.files.set(filename, PNG_1x1)
          outputs[nodeId] = { images: [{ filename, subfolder: "artifix", type: "output" }] }
        }
        if (node.class_type === "VHS_VideoCombine") {
          const filename = `${prefix}_00001.mp4`
          state.files.set(filename, mp4Bytes())
          outputs[nodeId] = { gifs: [{ filename, subfolder: "artifix", type: "output", format: "video/h264-mp4" }] }
        }
      }
      const failed = String(JSON.stringify(entry.prompt)).includes("[mock:error]")
      return send(res, 200, {
        [id]: {
          prompt: [0, id, entry.prompt, {}, Object.keys(outputs)],
          outputs: failed ? {} : outputs,
          status: failed
            ? { status_str: "error", completed: false, messages: [["execution_error", { node_type: "KSampler", exception_message: "mock failure" }]] }
            : { status_str: "success", completed: true, messages: [] },
        },
      })
    }
    if (req.method === "GET" && url.pathname === "/view") {
      const bytes = state.files.get(url.searchParams.get("filename") ?? "")
      if (!bytes) return send(res, 404, { error: "not found" })
      return send(res, 200, bytes, url.searchParams.get("filename").endsWith(".mp4") ? "video/mp4" : "image/png")
    }
    if (req.method === "POST" && url.pathname === "/upload/image") {
      const form = await request.formData()
      const image = form.get("image")
      if (!(image instanceof Blob)) return send(res, 400, { error: "no image" })
      const name = image.name || "upload.png"
      const subfolder = String(form.get("subfolder") ?? "")
      state.uploads.set(subfolder ? `${subfolder}/${name}` : name, Buffer.from(await image.arrayBuffer()))
      return send(res, 200, { name, subfolder, type: String(form.get("type") ?? "input") })
    }
    if (url.pathname === "/queue") {
      if (req.method === "GET")
        return send(res, 200, {
          queue_running: state.pending.slice(0, 1).map((id, i) => [i, id, {}, {}, []]),
          queue_pending: state.pending.slice(1).map((id, i) => [i + 1, id, {}, {}, []]),
        })
      const body = await request.json().catch(() => ({}))
      for (const id of body.delete ?? []) state.pending = state.pending.filter((p) => p !== id)
      if (body.clear) state.pending = state.pending.slice(0, 1)
      return send(res, 200, {})
    }
    if (req.method === "POST" && url.pathname === "/interrupt") {
      const body = await request.json().catch(() => ({}))
      const id = body.prompt_id ?? state.pending[0]
      const entry = state.prompts.get(id)
      if (entry) entry.interrupted = true
      state.pending = state.pending.filter((p) => p !== id)
      return send(res, 200, {})
    }
    return send(res, 404, { error: "not found" })
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => send(res, 500, { error: String(error?.message ?? error) }))
  })

  const mock = {
    state,
    url: "",
    listen() {
      return new Promise((resolve) => {
        server.listen(options.port ?? 0, "127.0.0.1", () => {
          mock.url = `http://127.0.0.1:${server.address().port}`
          resolve(mock)
        })
      })
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()))
    },
  }
  return mock
}
