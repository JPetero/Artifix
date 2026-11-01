"use client"

import {
  historyFailed,
  historyFiles,
  type ComfyFile,
  type ComfyHistoryEntry,
  type SystemStats,
} from "@/lib/local-gpu/comfy-client"
import {
  EDIT_LIGHTNING_LORA,
  CLEAN_AUDIO_NODE,
  FACE_FIX_NODES,
  H3_REALISM_LORAS,
  H3_REALISM_NODES,
  VIDEO_FACE_NODES,
  HAND_DETECTOR,
  HAND_FIX_NODES,
  NAG_NODE,
  UPSCALE_1080_NODES,
  hdReady,
  smoothInputs,
  type ApiWorkflow,
} from "@/lib/local-gpu/workflows"

import { parseWhisperOutput, type Word } from "@/lib/clipper/transcript"
import type { RenderSpec } from "@/lib/films/render-spec"

import { clipFinishWorkflow, type ClipFinish } from "./clip-finish"
import { explainEngineFailure } from "./diagnose"
import {
  engineFeatures,
  parseCapabilities,
  type EngineFeature,
} from "./features"
import { localWorkflow, picksBest, type LocalJob } from "./local-plan"
import { bestIndex, imageScore } from "./pick-best"

/**
 * The "Your PC" engine's browser side (decision 13.81): Artifix's page
 * calls the ComfyUI running on the user's own computer, which must allow
 * this site (`--enable-cors-header`). The routes are the 13.41 client's
 * (POST /prompt, GET /history/{id}, GET /view, POST /upload/image,
 * POST /interrupt, GET /system_stats). The result comes back as a File the
 * caller uploads to the user's library, so Cast and films can use it.
 */

export type EngineStatus =
  | {
      ok: true
      device: string
      vramGb: number | null
      ramGb: number | null
      version: string | null
      /** What this engine can run (13.116); empty when unknown. */
      features: EngineFeature[]
    }
  | { ok: false; error: string }

const UNREACHABLE =
  "Cannot reach ComfyUI on your PC. Start it with Start-Artifix-Engine.cmd (from the latest Artifix installer) and keep its window open. If your browser asks to allow access to devices on your local network, choose Allow. Then press Test connection."

async function call(
  base: string,
  path: string,
  init: RequestInit = {},
  timeoutMs = 30_000
): Promise<Response> {
  try {
    return await fetch(`${base}${path}`, {
      ...init,
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new Error(UNREACHABLE)
  }
}

async function json<T>(base: string, path: string, init?: RequestInit) {
  const response = await call(base, path, init)
  const body = (await response.json().catch(() => null)) as T | null
  if (!response.ok || body === null)
    throw new Error(
      `ComfyUI ${path.split("?")[0]} answered ${response.status}.`
    )
  return body
}

/**
 * What the engine can run (13.116), on its own: null when it cannot be
 * reached, so callers leave every tool on and let a run explain itself.
 */
export async function readEngineFeatures(
  base: string
): Promise<EngineFeature[] | null> {
  const [info, caps] = await Promise.all([
    json<Parameters<typeof engineFeatures>[0]>(base, "/object_info").catch(
      () => null
    ),
    json<unknown>(base, "/artifix/capabilities").catch(() => null),
  ])
  return info ? engineFeatures(info, parseCapabilities(caps)) : null
}

const vramByBase = new Map<string, Promise<number | null>>()

/**
 * The card's video memory in GB, for Auto engine power (13.155); null when
 * ComfyUI cannot be reached. Read once per address and page load.
 */
export function readVramGb(base: string): Promise<number | null> {
  let cached = vramByBase.get(base)
  if (!cached) {
    cached = json<SystemStats>(base, "/system_stats")
      .then((stats) => {
        const total = stats.devices?.[0]?.vram_total
        return total ? Math.round((total / 1024 ** 3) * 10) / 10 : null
      })
      .catch(() => {
        vramByBase.delete(base)
        return null
      })
    vramByBase.set(base, cached)
  }
  return cached
}

export async function checkEngine(base: string): Promise<EngineStatus> {
  try {
    const stats = await json<SystemStats>(base, "/system_stats")
    const device = stats.devices?.[0]
    // The feature list never fails the connection test (13.116).
    const [info, caps] = await Promise.all([
      json<Parameters<typeof engineFeatures>[0]>(base, "/object_info").catch(
        () => null
      ),
      json<unknown>(base, "/artifix/capabilities").catch(() => null),
    ])
    return {
      ok: true,
      device: device?.name ?? "Unknown device",
      vramGb: device?.vram_total
        ? Math.round((device.vram_total / 1024 ** 3) * 10) / 10
        : null,
      ramGb: stats.system?.ram_total
        ? Math.round((stats.system.ram_total / 1024 ** 3) * 10) / 10
        : null,
      version: stats.system?.comfyui_version ?? null,
      features: info ? engineFeatures(info, parseCapabilities(caps)) : [],
    }
  } catch (caught) {
    return {
      ok: false,
      error: caught instanceof Error ? caught.message : UNREACHABLE,
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener("abort", () => {
      clearTimeout(timer)
      reject(new DOMException("Canceled", "AbortError"))
    })
  })
}

/**
 * Best-quality jobs get the finishing passes this ComfyUI can run
 * (decisions 13.88, 13.89): SeedVR2 (videos to 1080p, images to twice the
 * size), and for videos smoothing to double the frame rate. A ComfyUI
 * without them still runs the plain job.
 */
async function finishingPasses(
  base: string,
  job: LocalJob,
  signal?: AbortSignal
) {
  if (job.quality !== "best") return {}
  const info = await json<
    Record<string, { input?: { required?: Record<string, unknown> } }>
  >(base, "/object_info", { signal }).catch(() => null)
  if (!info) return {}
  if (job.output === "image")
    return {
      hd: hdReady(info),
      faceFix: FACE_FIX_NODES.every((node) => info[node]),
      // Hand repair needs the owner-installed Impact Pack and its detector.
      handFix:
        HAND_FIX_NODES.every((node) => info[node]) &&
        JSON.stringify(
          info.UltralyticsDetectorProvider?.input?.required?.model_name ?? []
        ).includes(HAND_DETECTOR),
    }
  return {
    hd: hdReady(info),
    // Real-ESRGAN with our own node when installed (13.99), else SeedVR2.
    upscale1080: UPSCALE_1080_NODES.every((node) => info[node]),
    nag: Boolean(info[NAG_NODE]),
    videoFace: VIDEO_FACE_NODES.every((node) => info[node]),
    // The 30% blend inside our upscale node when it has `strength` (13.145).
    upscaleInNode: JSON.stringify(info.ArtifixUpscaleFrames ?? {}).includes(
      '"strength"'
    ),
    smooth: smoothInputs(info) ?? undefined,
  }
}

export type LocalProgress = "uploading" | "queued" | "running" | "downloading"

/**
 * Runs one job on the user's ComfyUI and answers the output as a File.
 * Aborting interrupts the prompt there. Videos can take many minutes on a
 * modest PC, so there is no overall timeout, only a check every 3 s.
 */
/** The H3 model file the PC's MiniMax H3 workflows load (13.53, 13.144). */
const H3_MODEL = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"

/** True when the user's ComfyUI lists the MiniMax H3 model (13.144). */
export async function engineHasH3(
  base: string,
  signal?: AbortSignal
): Promise<boolean> {
  const info = await json<Record<string, unknown>>(
    base,
    "/object_info/UNETLoader",
    { signal }
  ).catch(() => null)
  return JSON.stringify(info ?? {}).includes(H3_MODEL)
}

/** True when the user's ComfyUI has Krea 2 and our face nodes (13.152, 13.154). */
async function engineHasPhotoPass(
  base: string,
  signal?: AbortSignal
): Promise<boolean> {
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  }).catch(() => null)
  if (!info || !FACE_FIX_NODES.every((node) => node in info)) return false
  return JSON.stringify(info.UNETLoader ?? {}).includes("krea2")
}

/** True when the Impact Pack detailer and its face and hand models are there (13.153). */
async function engineHasHandFix(
  base: string,
  signal?: AbortSignal
): Promise<boolean> {
  const info = await json<Record<string, { input?: { required?: Record<string, unknown> } }>>(
    base,
    "/object_info",
    { signal }
  ).catch(() => null)
  if (!info || !HAND_FIX_NODES.every((node) => info[node])) return false
  const models = JSON.stringify(
    info.UltralyticsDetectorProvider?.input?.required?.model_name ?? []
  )
  return models.includes(HAND_DETECTOR) && models.includes("face_yolov8m")
}

/** True when the user's ComfyUI lists a LoRA file (13.147). */
async function engineHasLora(
  base: string,
  name: string,
  signal?: AbortSignal
): Promise<boolean> {
  const info = await json<Record<string, unknown>>(
    base,
    "/object_info/LoraLoaderModelOnly",
    { signal }
  ).catch(() => null)
  return JSON.stringify(info ?? {}).includes(name)
}

/** True when LoRAtech's H3 realism LoRAs and the attention node are there (13.159). */
async function engineHasH3Realism(
  base: string,
  signal?: AbortSignal
): Promise<boolean> {
  const info = await json<Record<string, { input?: { required?: Record<string, unknown> } }>>(
    base,
    "/object_info",
    { signal }
  ).catch(() => null)
  if (!info || !H3_REALISM_NODES.every((node) => info[node])) return false
  const listed = info.LoraLoaderModelOnly?.input?.required?.lora_name
  const loras = Array.isArray(listed) && Array.isArray(listed[0]) ? listed[0] : []
  // Windows lists "MINIMAX\x"; other systems "MINIMAX/x".
  const has = (name: string) =>
    loras.some((lora) => String(lora).replace(/\//g, "\\") === name)
  return H3_REALISM_LORAS.every(([lora]) => has(lora))
}

/** True when the user's ComfyUI has a node (13.161). */
async function engineHasNode(
  base: string,
  node: string,
  signal?: AbortSignal
): Promise<boolean> {
  const info = await json<Record<string, unknown>>(
    base,
    `/object_info/${node}`,
    { signal }
  ).catch(() => null)
  return Boolean(info && node in info)
}

export async function runLocalJob(
  base: string,
  job: LocalJob,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const jobId = crypto.randomUUID()
  const upload = async (url: string, name: string) => {
    const source = await fetch(url, { signal })
    if (!source.ok) throw new Error("Could not read the reference image.")
    const form = new FormData()
    form.append("image", await source.blob(), name)
    form.append("type", "input")
    form.append("subfolder", "artifix")
    form.append("overwrite", "true")
    const uploaded = await json<{ name: string; subfolder?: string }>(
      base,
      "/upload/image",
      { method: "POST", body: form, signal }
    )
    return uploaded.subfolder
      ? `${uploaded.subfolder}/${uploaded.name}`
      : uploaded.name
  }
  let image: string | null = null
  const moreImages: string[] = []
  if (job.imageUrl) {
    onProgress?.("uploading")
    image = await upload(job.imageUrl, `${jobId}.png`)
    // The face's other pictures or an outfit, beside the first (13.148).
    for (const [index, url] of (job.moreImageUrls ?? []).entries())
      moreImages.push(await upload(url, `${jobId}-${index + 2}.png`))
  }
  const seed = 1 + Math.floor(Math.random() * 1_000_000)
  const passes = {
    ...(await finishingPasses(base, job, signal)),
    // Reference pictures in 4 steps when the Lightning LoRA is there (13.147).
    editLightning:
      job.workflow === "qwen-edit" &&
      (await engineHasLora(base, EDIT_LIGHTNING_LORA, signal)),
    // H3 at 10 steps with LoRAtech's realism LoRAs (13.159).
    h3Realism:
      job.workflow.startsWith("minimax-h3") &&
      (await engineHasH3Realism(base, signal)),
    // H3's sound through our hiss filter (13.161).
    cleanAudio:
      job.workflow.startsWith("minimax-h3") &&
      (await engineHasNode(base, CLEAN_AUDIO_NODE, signal)),
    moreImages,
    // The photo pass needs Z-Image and our face nodes (13.152).
    photoPass:
      job.workflow === "qwen-edit" &&
      job.quality === "best" &&
      (await engineHasPhotoPass(base, signal)),
    // Skin and hands after it, with the Impact Pack's detailer (13.153).
    photoDetail: await engineHasHandFix(base, signal),
  }
  // Best images (13.91, faster in 13.92): four quick previews, one seed
  // each; the sharpest seed is rendered again at full steps and only it
  // gets face repair, the detail pass and SeedVR2. A full-step batch of
  // four took 25 min on an RTX 4060; four previews take under 4.
  if (picksBest(job) && passes.hd) {
    const preview = { ...job, quality: "fast" as const }
    const scores: number[] = []
    for (let k = 0; k < BEST_OF; k++) {
      const [file] = await submitAndWait(
        base,
        localWorkflow(preview, image, seed + k, `${jobId}-p${k}`),
        jobId,
        job.output,
        { signal, onProgress }
      )
      scores.push(await blobScore(await download(base, file!, signal)))
    }
    const [final] = await submitAndWait(
      base,
      localWorkflow(job, image, seed + bestIndex(scores), jobId, passes),
      jobId,
      job.output,
      { signal, onProgress }
    )
    return toFile(await download(base, final!, signal), final!.filename, job)
  }
  const [file] = await submitAndWait(
    base,
    localWorkflow(job, image, seed, jobId, passes),
    jobId,
    job.output,
    { signal, onProgress }
  )
  return toFile(await download(base, file!, signal), file!.filename, job)
}

const BEST_OF = 4

/** Fine-detail score of an image blob, read through a canvas. */
async function blobScore(blob: Blob): Promise<number> {
  const bitmap = await createImageBitmap(blob)
  // Scored at a fixed small width: fast, and fair across sizes.
  const width = 512
  const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext("2d")
  if (!context) return 0
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return imageScore(
    context.getImageData(0, 0, width, height).data,
    width,
    height
  )
}

/** Queues a workflow and waits for its output files (images or video). */
async function submitAndWait(
  base: string,
  workflow: ApiWorkflow,
  jobId: string,
  output: LocalJob["output"],
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<ComfyFile[]> {
  return queueAndPoll(
    base,
    workflow,
    jobId,
    (entry) => {
      const files = historyFiles(entry).filter((f) =>
        output === "video"
          ? /\.(mp4|webm|mov)$/i.test(f.filename)
          : /\.(png|jpe?g|webp)$/i.test(f.filename)
      )
      if (files.length) return files
      if (entry.status?.completed)
        throw new Error("The job finished without a file.")
      return null
    },
    options
  )
}

/**
 * Queues a workflow and polls its history every 3 s until `pick` answers
 * from the entry (decision 13.117: a job may answer data, not files).
 * Aborting interrupts the prompt on the engine.
 */
async function queueAndPoll<T>(
  base: string,
  workflow: ApiWorkflow,
  jobId: string,
  pick: (entry: ComfyHistoryEntry) => T | null,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<T> {
  const { signal, onProgress } = options
  onProgress?.("queued")
  const queued = await json<{ prompt_id?: string; error?: unknown }>(
    base,
    "/prompt",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: jobId }),
      signal,
    }
  ).catch((caught: unknown) => {
    throw new Error(
      caught instanceof Error && caught.message !== UNREACHABLE
        ? `${caught.message} Check that the models from the Artifix installer are in place.`
        : UNREACHABLE
    )
  })
  const promptId = queued.prompt_id
  if (!promptId) throw new Error("ComfyUI did not accept the job.")

  const interrupt = () =>
    void fetch(`${base}/interrupt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt_id: promptId }),
    }).catch(() => null)
  signal?.addEventListener("abort", interrupt, { once: true })
  try {
    for (;;) {
      await sleep(3_000, signal)
      const history = await json<Record<string, ComfyHistoryEntry>>(
        base,
        `/history/${encodeURIComponent(promptId)}`
      )
      const entry = history[promptId]
      if (!entry) {
        onProgress?.("running")
        continue
      }
      const failed = historyFailed(entry)
      if (failed)
        throw new Error(
          `Your PC could not finish it. ${explainEngineFailure(failed)}`
        )
      const picked = pick(entry)
      if (picked === null) continue
      onProgress?.("downloading")
      return picked
    }
  } finally {
    signal?.removeEventListener("abort", interrupt)
  }
}

async function download(
  base: string,
  file: ComfyFile,
  signal?: AbortSignal
): Promise<Blob> {
  const query = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder ?? "",
    type: file.type ?? "output",
  })
  const view = await call(base, `/view?${query}`, { signal }, 300_000)
  if (!view.ok) throw new Error("Could not download the result.")
  return view.blob()
}

function toFile(blob: Blob, name: string, job: LocalJob): File {
  const type =
    blob.type && blob.type !== "application/octet-stream"
      ? blob.type
      : job.output === "video"
        ? "video/mp4"
        : "image/png"
  return new File([blob], name, { type })
}

/**
 * Finishes a made clip on the user's ComfyUI (decision 13.101): upscale to
 * 1080p or smooth slow motion. Answers the new video as a File for the
 * library. Fails early, in words, when this ComfyUI lacks the pass.
 */
export async function runClipFinish(
  base: string,
  mode: ClipFinish,
  videoUrl: string,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<
    Record<string, { input?: { required?: Record<string, unknown> } }>
  >(base, "/object_info", { signal })
  if (!info.LoadVideo || !info.GetVideoComponents || !info.VHS_VideoCombine)
    throw new Error(
      "Your ComfyUI is too old to load videos. Update it with the latest Artifix installer."
    )
  const smooth = mode === "slowmo" ? smoothInputs(info) : null
  if (mode === "upscale" && !UPSCALE_1080_NODES.every((node) => info[node]))
    throw new Error(
      "Upscaling needs the Artifix nodes from the latest installer."
    )
  if (mode === "slowmo" && !smooth)
    throw new Error(
      "Slow motion needs the frame interpolation pack from the Artifix installer."
    )
  const jobId = crypto.randomUUID()
  onProgress?.("uploading")
  const source = await fetch(videoUrl, { signal })
  if (!source.ok) throw new Error("Could not read the clip.")
  const form = new FormData()
  form.append("image", await source.blob(), `artifix-${jobId}.mp4`)
  form.append("type", "input")
  form.append("overwrite", "true")
  const uploaded = await json<{ name: string; subfolder?: string }>(
    base,
    "/upload/image",
    { method: "POST", body: form, signal }
  )
  const name = uploaded.subfolder
    ? `${uploaded.subfolder}/${uploaded.name}`
    : uploaded.name
  const [file] = await submitAndWait(
    base,
    clipFinishWorkflow(mode, name, jobId, smooth),
    jobId,
    "video",
    { signal, onProgress }
  )
  const blob = await download(base, file!, signal)
  return new File([blob], file!.filename, { type: "video/mp4" })
}

export type FilmRenderStep =
  | { step: "sending"; done: number; total: number }
  | { step: "rendering" }
  | { step: "downloading" }

/** A file's extension for its name on the engine (from the URL or type). */
function extensionOf(url: string, type: string): string {
  const fromUrl = /\.([a-z0-9]{2,4})(?:$|\?)/i.exec(new URL(url).pathname)?.[1]
  if (fromUrl) return fromUrl.toLowerCase()
  const fromType = /\/(mp4|webm|png|jpe?g|webp|mpeg|wav|ogg)/.exec(type)?.[1]
  return fromType === "mpeg" ? "mp3" : (fromType ?? "bin")
}

/**
 * Full-quality film export on the user's engine (decision 13.106): sends
 * the film's media and caption images to ComfyUI's input/artifix folder,
 * runs ArtifixRenderFilm with the description `build` makes from the
 * engine's file names, and answers the MP4.
 */
export async function runFilmRender(
  base: string,
  input: {
    urls: readonly string[]
    captions: readonly { blob: Blob; start: number; end: number }[]
    build: (
      name: (url: string) => string,
      captions: { file: string; start: number; end: number }[]
    ) => RenderSpec
  },
  options: { signal?: AbortSignal; onProgress?: (step: FilmRenderStep) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixRenderFilm)
    throw new Error(
      "Full-quality export needs the Artifix nodes from the latest installer. Update the engine, then try again."
    )
  const jobId = crypto.randomUUID().slice(0, 8)
  const total =
    input.urls.length + new Set(input.captions.map((c) => c.blob)).size
  let done = 0
  const send = async (blob: Blob, file: string) => {
    onProgress?.({ step: "sending", done, total })
    const form = new FormData()
    form.append("image", blob, file)
    form.append("type", "input")
    form.append("subfolder", "artifix")
    form.append("overwrite", "true")
    const uploaded = await json<{ name: string }>(base, "/upload/image", {
      method: "POST",
      body: form,
      signal,
    })
    done += 1
    return uploaded.name
  }
  const names = new Map<string, string>()
  for (const [i, url] of input.urls.entries()) {
    const source = await fetch(url, { signal })
    if (!source.ok) throw new Error("Could not read one of the film's files.")
    const blob = await source.blob()
    names.set(
      url,
      await send(blob, `film-${jobId}-${i}.${extensionOf(url, blob.type)}`)
    )
  }
  // Each distinct overlay image goes up once (13.132).
  const sent = new Map<Blob, string>()
  const captions: { file: string; start: number; end: number }[] = []
  for (const caption of input.captions) {
    let file = sent.get(caption.blob)
    if (!file) {
      file = await send(caption.blob, `film-${jobId}-c${sent.size}.png`)
      sent.set(caption.blob, file)
    }
    captions.push({ file, start: caption.start, end: caption.end })
  }
  const spec = input.build((url) => names.get(url)!, captions)
  onProgress?.({ step: "rendering" })
  const [file] = await submitAndWait(
    base,
    {
      render: {
        class_type: "ArtifixRenderFilm",
        inputs: { film: JSON.stringify(spec) },
      },
    },
    jobId,
    "video",
    { signal }
  )
  onProgress?.({ step: "downloading" })
  const blob = await download(base, file!, signal)
  return new File([blob], file!.filename, { type: "video/mp4" })
}

/**
 * Removes a picture's background on the user's engine (decision 13.111):
 * uploads it to input/artifix, runs ArtifixRemoveBackground (BiRefNet) and
 * answers the transparent PNG.
 */
export async function runCutout(
  base: string,
  imageUrl: string,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixRemoveBackground)
    throw new Error(
      "Remove background needs the Artifix nodes and the BiRefNet model from the latest installer."
    )
  const jobId = crypto.randomUUID().slice(0, 8)
  onProgress?.("uploading")
  const name = await sendInput(base, imageUrl, `cutout-${jobId}`, signal)
  const [file] = await submitAndWait(
    base,
    {
      cutout: {
        class_type: "ArtifixRemoveBackground",
        inputs: { image: name },
      },
    },
    jobId,
    "image",
    { signal, onProgress }
  )
  const result = await download(base, file!, signal)
  return new File([result], file!.filename, { type: "image/png" })
}

/** Sends a file by URL to the engine's input/artifix; answers its name there. */
async function sendInput(
  base: string,
  url: string,
  stem: string,
  signal?: AbortSignal
): Promise<string> {
  const source = await fetch(url, { signal })
  if (!source.ok) throw new Error("Could not read the file to send.")
  const blob = await source.blob()
  const form = new FormData()
  form.append("image", blob, `${stem}.${extensionOf(url, blob.type)}`)
  form.append("type", "input")
  form.append("subfolder", "artifix")
  form.append("overwrite", "true")
  const uploaded = await json<{ name: string }>(base, "/upload/image", {
    method: "POST",
    body: form,
    signal,
  })
  return uploaded.name
}

export const VIDEO_BACKGROUNDS = [
  "green",
  "blur",
  "black",
  "white",
  "image",
] as const
export type VideoBackground = (typeof VIDEO_BACKGROUNDS)[number]

/**
 * Replaces a clip's background on the user's engine (decision 13.112):
 * ArtifixRemoveVideoBackground runs BiRefNet on its frames and places the
 * subject on green, black, white, the clip blurred, or `pictureUrl`.
 */
export async function runVideoCutout(
  base: string,
  videoUrl: string,
  background: VideoBackground,
  pictureUrl: string | null,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixRemoveVideoBackground)
    throw new Error(
      "Video background needs the Artifix nodes and the BiRefNet model from the latest installer."
    )
  if (background === "image" && !pictureUrl)
    throw new Error("Pick a place with a picture for the background.")
  const jobId = crypto.randomUUID().slice(0, 8)
  onProgress?.("uploading")
  const video = await sendInput(base, videoUrl, `clip-${jobId}`, signal)
  const picture =
    background === "image" && pictureUrl
      ? await sendInput(base, pictureUrl, `place-${jobId}`, signal)
      : ""
  const [file] = await submitAndWait(
    base,
    {
      cutout: {
        class_type: "ArtifixRemoveVideoBackground",
        inputs: { video, background, picture },
      },
    },
    jobId,
    "video",
    { signal, onProgress }
  )
  const result = await download(base, file!, signal)
  return new File([result], file!.filename, { type: "video/mp4" })
}

/**
 * Speech to text on the user's engine (decision 13.117): sends a clip or
 * voice line, runs ArtifixTranscribe (faster-whisper large-v3) and answers
 * its words with their times in the file.
 */
export async function runTranscribe(
  base: string,
  mediaUrl: string,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<Word[]> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixTranscribe)
    throw new Error(
      "Captions from speech need the Artifix nodes from the latest installer."
    )
  const jobId = crypto.randomUUID().slice(0, 8)
  onProgress?.("uploading")
  const media = await sendInput(base, mediaUrl, `speech-${jobId}`, signal)
  return queueAndPoll(
    base,
    { speech: { class_type: "ArtifixTranscribe", inputs: { media } } },
    jobId,
    (entry) => {
      const outputs = (entry.outputs ?? {}) as Record<
        string,
        { artifix_transcript?: unknown }
      >
      const raw = Object.values(outputs).find((out) =>
        Array.isArray(out.artifix_transcript)
      )?.artifix_transcript as unknown[] | undefined
      if (!raw?.length) {
        if (entry.status?.completed)
          throw new Error("Speech to text finished without words.")
        return null
      }
      return parseWhisperOutput(String(raw[0])).words
    },
    { signal, onProgress }
  )
}

/**
 * Reframes a clip to the film's shape on the user's engine (decision
 * 13.118): ArtifixReframe crops it to the aspect with the crop following
 * the subject (BiRefNet), keeping its resolution and sound.
 */
export async function runReframe(
  base: string,
  videoUrl: string,
  aspect: "16:9" | "9:16" | "1:1",
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixReframe)
    throw new Error(
      "Reframing needs the Artifix nodes and the BiRefNet model from the latest installer."
    )
  const jobId = crypto.randomUUID().slice(0, 8)
  onProgress?.("uploading")
  const video = await sendInput(base, videoUrl, `reframe-${jobId}`, signal)
  const [file] = await submitAndWait(
    base,
    { reframe: { class_type: "ArtifixReframe", inputs: { video, aspect } } },
    jobId,
    "video",
    { signal, onProgress }
  )
  const result = await download(base, file!, signal)
  return new File([result], file!.filename, { type: "video/mp4" })
}

/**
 * Steadies a shaky clip on the user's engine (decision 13.120):
 * ArtifixStabilize runs FFmpeg's vid.stab (or deshake), keeping the sound.
 */
export async function runStabilize(
  base: string,
  videoUrl: string,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixStabilize)
    throw new Error(
      "Stabilising needs the Artifix nodes from the latest installer."
    )
  const jobId = crypto.randomUUID().slice(0, 8)
  onProgress?.("uploading")
  const video = await sendInput(base, videoUrl, `shaky-${jobId}`, signal)
  const [file] = await submitAndWait(
    base,
    { steady: { class_type: "ArtifixStabilize", inputs: { video } } },
    jobId,
    "video",
    { signal, onProgress }
  )
  const result = await download(base, file!, signal)
  return new File([result], file!.filename, { type: "video/mp4" })
}

/**
 * Reverses a clip, or plays it forward then back (boomerang), on the
 * user's engine (decision 13.123), sound included.
 */
export async function runReverse(
  base: string,
  videoUrl: string,
  mode: "reverse" | "boomerang",
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const info = await json<Record<string, unknown>>(base, "/object_info", {
    signal,
  })
  if (!info.ArtifixReverse)
    throw new Error(
      "Reverse needs the Artifix nodes from the latest installer."
    )
  const jobId = crypto.randomUUID().slice(0, 8)
  onProgress?.("uploading")
  const video = await sendInput(base, videoUrl, `reverse-${jobId}`, signal)
  const [file] = await submitAndWait(
    base,
    { reverse: { class_type: "ArtifixReverse", inputs: { video, mode } } },
    jobId,
    "video",
    { signal, onProgress }
  )
  const result = await download(base, file!, signal)
  return new File([result], file!.filename, { type: "video/mp4" })
}
