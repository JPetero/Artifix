import { randomInt, randomUUID } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { NextResponse } from "next/server"

import { hardwareSummary } from "@/lib/local-gpu/hardware"

import { ADMIN_WRITE_LIMIT } from "@/lib/admin/guard"
import {
  applyCharacter,
  parseLoraLines,
  type Character,
} from "@/lib/local-gpu/characters"
import { modelLists } from "@/lib/local-gpu/comfy-client"
import { detectFfmpeg } from "@/lib/local-gpu/ffmpeg"
import { diskShortfall, exportJob, freeBytes } from "@/lib/local-gpu/batch"
import {
  ACTIVE,
  FILE_NAME,
  JOB_ID,
  type JobStep,
  type LocalGpuJob,
} from "@/lib/local-gpu/jobs"
import { isArchitecture } from "@/lib/local-gpu/lora-compat"
import { checkLoras } from "@/lib/local-gpu/lora-library"
import {
  isLongFormFamily,
  LONGFORM_WORKFLOWS,
  planLongForm,
} from "@/lib/local-gpu/longform"
import {
  ensureLocalGpuWorker,
  localGpuAccess,
  localGpuRuntime,
} from "@/lib/local-gpu/server"
import { composeVideoPrompt, isCameraMove } from "@/lib/local-gpu/motion"
import { parseScenePreset } from "@/lib/local-gpu/presets"
import { checkPromptForMinors } from "@/lib/local-gpu/prompt-filter"
import {
  ATTESTATION_REQUIRED,
  ATTESTATION_STATEMENT,
  attestationRecord,
  validateSubmission,
  type Attestation,
} from "@/lib/local-gpu/submission"
import {
  FACE_DETAIL_NODES,
  isWorkflowId,
  loraMismatch,
  missingFiles,
  missingNodes,
  resolveParams,
  smoothInputs,
  WORKFLOW_IDS,
  WORKFLOWS,
  type SmoothInputs,
  type WorkflowId,
  type WorkflowParams,
} from "@/lib/local-gpu/workflows"
import { consumeRateLimit } from "@/lib/rate-limit"
import { planScenes, SCENE_LENGTHS } from "@/lib/local-gpu/scenes"
import {
  CLASS_WORDS,
  type ClassWord,
  type PhotoUpload,
} from "@/lib/local-gpu/training"

/**
 * /api/admin/local-gpu (decision 13.41): the Local GPU studio's API. Admin
 * with verified 2FA only, never in production, ComfyUI at LOCAL_GPU_URL.
 * GET: jobs with live progress, characters, scene presets, the LoRA
 * library (+ connection, models and missing nodes with ?status=1).
 * POST (multipart): action submit | batch (prompt lines × variations,
 * 13.60) | longform | scenes (long videos from keyframes, 13.66) | cancel |
 * retry | export | character-save | character-default | character-delete |
 * preset-save | preset-delete | lora-inspect | lora-update (13.65) |
 * train-start | train-cancel | train-retry | train-install | train-log
 * (LoRA training from photos, 13.68).
 * Admin runs cost 0 credits: nothing here touches the ledger.
 */

export const dynamic = "force-dynamic"

const MAX_UPLOAD = 15 * 1024 * 1024
const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

export async function GET(request: Request) {
  const access = await localGpuAccess()
  if (!access.ok) return fail(access.status, access.message)
  const runtime = localGpuRuntime(access.config)
  const jobs = await runtime.store.list()
  if (jobs.some((j) => ACTIVE.includes(j.status))) ensureLocalGpuWorker(runtime)
  const ffmpeg = await detectFfmpeg()
  const body: Record<string, unknown> = {
    jobs: withProgress(runtime, jobs),
    characters: await runtime.characters.list(),
    presets: await runtime.presets.list(),
    loraLibrary: await runtime.loras.list(),
    exportDir: access.config.exportDir,
    trainings: runtime.trainer ? await runtime.trainer.list() : [],
    trainingOff: runtime.trainerOff ?? null,
    queuePaused: runtime.queue.paused(),
    ffmpeg: ffmpeg?.source ?? null,
    hardware: await hardwareSummary(),
  }
  if (new URL(request.url).searchParams.get("status")) {
    try {
      const [stats, info] = await Promise.all([
        runtime.client.systemStats(),
        runtime.client.objectInfo(),
      ])
      const available = new Set(Object.keys(info))
      body.connection = {
        ok: true,
        comfyui: stats.system?.comfyui_version ?? null,
        devices: (stats.devices ?? []).map((d) => ({
          name: d.name ?? "unknown",
          vramTotal: d.vram_total ?? 0,
          vramFree: d.vram_free ?? 0,
        })),
      }
      body.models = modelLists(info)
      body.faceDetailer = FACE_DETAIL_NODES.every((n) => available.has(n))
      body.smoother = smoothInputs(info) !== null
      body.missing = Object.fromEntries(
        WORKFLOW_IDS.map((id) => [
          id,
          missingNodes(id, available).message ??
            missingFiles(id, info).message ??
            null,
        ])
      )
    } catch (error) {
      body.connection = { ok: false, error: (error as Error).message }
    }
  }
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } })
}

/**
 * Live state per job: the running step's ComfyUI progress (sampler steps,
 * nodes done) and, for jobs still waiting here, their place in the queue.
 */
function withProgress(
  runtime: ReturnType<typeof localGpuRuntime>,
  jobs: LocalGpuJob[]
) {
  const waiting = jobs
    .filter(
      (j) =>
        j.status === "queued" ||
        (j.status === "running" &&
          !j.steps.some((s) => s.status === "submitted"))
    )
    .map((j) => j.id)
    .reverse()
  return jobs.map((job) => {
    const step = job.steps.find((s) => s.status === "submitted")
    const live = step?.promptId
      ? runtime.progress.get(step.promptId)
      : undefined
    const position = waiting.indexOf(job.id)
    return {
      ...job,
      live: live
        ? {
            ...live,
            step: step!.index,
            nodeCount: step!.nodeCount,
          }
        : undefined,
      position: position >= 0 ? position + 1 : undefined,
    }
  })
}

const text = (form: FormData, key: string) => {
  const value = form.get(key)
  return typeof value === "string" ? value.trim() : ""
}
const num = (form: FormData, key: string) => {
  const value = text(form, key)
  return value === "" ? undefined : Number(value)
}

export async function POST(request: Request) {
  // Same-origin only (session cookies are SameSite=Lax; this is belt and braces).
  const origin = request.headers.get("origin")
  if (!origin || origin !== new URL(request.url).origin)
    return fail(403, "Cross-origin request refused.")
  const access = await localGpuAccess()
  if (!access.ok) return fail(access.status, access.message)
  const limit = await consumeRateLimit(ADMIN_WRITE_LIMIT, access.admin.id)
  if (!limit.allowed) return fail(429, "Too many changes in a minute.")
  const runtime = localGpuRuntime(access.config)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return fail(400, "Send the form as multipart/form-data.")
  }
  const action = text(form, "action")

  if (action === "cancel" || action === "retry") {
    const id = text(form, "id")
    if (!JOB_ID.test(id)) return fail(400, "Unknown job.")
    const ok =
      action === "cancel"
        ? await runtime.runner.cancel(id)
        : await runtime.runner.retry(id)
    if (action === "retry" && ok) ensureLocalGpuWorker(runtime)
    return ok
      ? NextResponse.json({ ok })
      : fail(409, `Cannot ${action} this job now.`)
  }
  if (action === "queue-pause" || action === "queue-resume") {
    runtime.queue.setPaused(action === "queue-pause")
    if (action === "queue-resume") ensureLocalGpuWorker(runtime)
    return NextResponse.json({ ok: true, queuePaused: runtime.queue.paused() })
  }
  if (action === "move-up" || action === "move-down") {
    const id = text(form, "id")
    if (!JOB_ID.test(id)) return fail(400, "Unknown job.")
    const ok = await runtime.runner.move(id, action === "move-up" ? -1 : 1)
    return ok ? NextResponse.json({ ok }) : fail(409, "This job cannot move now.")
  }
  if (action === "export") {
    const job = await runtime.store.get(text(form, "id"))
    if (!job || job.status !== "done")
      return fail(409, "Only finished jobs export.")
    const result = await exportJob(
      job,
      runtime.store.jobDir(job.id),
      access.config.exportDir
    )
    return NextResponse.json({ ...result, dir: access.config.exportDir })
  }
  if (action === "preset-save") {
    const preset = parseScenePreset((key) => text(form, key))
    if ("error" in preset) return fail(400, preset.error)
    for (const value of [preset.prompt, preset.motion]) {
      const check = checkPromptForMinors(value)
      if (!check.ok) return fail(400, check.reason)
    }
    return NextResponse.json({ preset: await runtime.presets.add(preset) })
  }
  if (action === "preset-delete") {
    const ok = await runtime.presets.remove(text(form, "id"))
    return ok ? NextResponse.json({ ok }) : fail(404, "Unknown preset.")
  }
  if (action === "lora-inspect") return inspectLoras(runtime, form)
  if (action.startsWith("train-"))
    return trainingAction(runtime, form, action, access.admin.id)
  if (action === "lora-update") {
    const name = text(form, "name")
    if (!LORA_FILE.test(name) || name.includes(".."))
      return fail(400, "Invalid LoRA file name.")
    const override = text(form, "override")
    if (override && !isArchitecture(override))
      return fail(400, "Unknown architecture.")
    const strength = num(form, "defaultStrength")
    const triggerWords = text(form, "triggerWords").slice(0, 300)
    const check = checkPromptForMinors(triggerWords)
    if (!check.ok) return fail(400, check.reason)
    const entry = await runtime.loras.upsert(name, (e) => {
      e.override = override && isArchitecture(override) ? override : undefined
      e.triggerWords = triggerWords || undefined
      e.defaultStrength =
        strength !== undefined && Number.isFinite(strength)
          ? Math.min(2, Math.max(-2, strength))
          : undefined
      e.notes = text(form, "notes").slice(0, 500) || undefined
    })
    return NextResponse.json({ entry })
  }
  if (action === "scenes") return submitScenes(runtime, form, access.admin.id)
  if (action === "character-save")
    return saveCharacter(runtime, form, access.admin.id)
  if (action === "character-default") {
    const id = text(form, "id")
    const ok = await runtime.characters.setDefault(id || null)
    return ok ? NextResponse.json({ ok }) : fail(404, "Unknown character.")
  }
  if (action === "character-delete") {
    const ok = await runtime.characters.remove(text(form, "id"))
    return ok ? NextResponse.json({ ok }) : fail(404, "Unknown character.")
  }
  if (action !== "submit" && action !== "longform" && action !== "batch")
    return fail(400, "Unknown action.")

  const longform = action === "longform"
  // Batch (13.60): every prompt line × variations, each with its own seed.
  const batch = action === "batch"
  // Long-form family: Wan 2.2 by default (quality first, 13.50), or H3.
  const familyValue = text(form, "videoFamily") || "wan22"
  if (longform && !isLongFormFamily(familyValue))
    return fail(400, "Pick the video model.")
  const family = isLongFormFamily(familyValue) ? familyValue : "wan22"
  const chain = LONGFORM_WORKFLOWS[family]
  const workflowValue = longform ? chain.i2v : text(form, "workflow")
  if (!isWorkflowId(workflowValue)) return fail(400, "Pick a workflow.")
  const file = uploadedFile(form)
  // Image to video from a finished output of this studio (no re-upload).
  const sourceJobId = text(form, "sourceJob")
  let source: { job: LocalGpuJob; file: string } | undefined
  if (sourceJobId) {
    const job = JOB_ID.test(sourceJobId)
      ? await runtime.store.get(sourceJobId)
      : undefined
    const name = text(form, "sourceFile")
    if (
      !job ||
      !FILE_NAME.test(name) ||
      !job.outputs.includes(name) ||
      !/\.(png|jpe?g|webp)$/i.test(name)
    )
      return fail(400, "Pick a finished image to animate.")
    if (file)
      return fail(400, "Use either an upload or a generated image, not both.")
    source = { job, file: name }
  }
  const characterId = text(form, "character")
  const character = characterId
    ? await runtime.characters.get(characterId)
    : undefined
  if (characterId && !character) return fail(400, "Unknown character.")
  const video = longform || WORKFLOWS[workflowValue].output === "video"
  const camera = text(form, "camera") || "none"
  if (!isCameraMove(camera)) return fail(400, "Unknown camera move.")
  const motion = (p: string) =>
    video
      ? composeVideoPrompt({ prompt: p, motion: text(form, "motion"), camera })
      : p
  const variations = Math.round(
    Math.min(20, Math.max(1, num(form, "variations") ?? 4))
  )
  let prompts =
    longform || batch
      ? text(form, "prompts")
          .split(/\r?\n/)
          .filter((p) => p.trim())
      : [text(form, "prompt")]
  if (batch && prompts.length * variations > MAX_BATCH)
    return fail(
      400,
      `Keep a batch to ${MAX_BATCH} items (prompts × variations).`
    )
  if (character)
    prompts = prompts.map((p) =>
      [character.prompt, p].filter(Boolean).join(", ")
    )
  prompts = prompts.map(motion)
  // Long-form without a start image begins with text to video.
  const checkWorkflow: WorkflowId =
    longform && !file ? chain.t2v : workflowValue
  // Long-form: the model picker sets the image-to-video (continuation) model.
  const modelDefault = longform
    ? WORKFLOWS[chain.i2v].defaults.model
    : undefined
  // A character face reference stands in for an upload (attested at save).
  const characterFace =
    !file &&
    character?.face &&
    (checkWorkflow === "sdxl-faceid" || checkWorkflow === "sdxl-i2i")
      ? character.face
      : undefined
  const invalid = validateSubmission({
    workflow: checkWorkflow,
    prompts,
    hasImage: Boolean(file || characterFace || source),
    attested:
      Boolean(characterFace || source) || text(form, "attest") === "yes",
  })
  if (invalid) return fail(400, invalid)
  const ffmpeg = await detectFfmpeg()
  if (video && !ffmpeg)
    return fail(
      400,
      "Video jobs need ffmpeg for the AI-generated label and stitching. Install ffmpeg or set LOCAL_GPU_FFMPEG (docs/local-gpu.md)."
    )

  let comfyImage: string | undefined = characterFace?.comfyImage
  let attestation = characterFace?.attestation
  const jobsNeeded = longform
    ? Number(num(form, "clips") ?? 3)
    : batch
      ? prompts.length * variations
      : 1
  const free = await freeBytes(runtime.store.dataDir)
  const short = diskShortfall(
    free,
    Math.max(1, Math.min(jobsNeeded, 240)),
    video ? "video" : "image"
  )
  if (short) return fail(507, short)
  if ((batch || longform) && free !== null && free < MIN_FREE_BYTES)
    return fail(
      507,
      `Only ${(free / 1e9).toFixed(1)} GB free on the output drive; free at least 5 GB before a batch.`
    )
  if (file) {
    const saved = await saveUpload(runtime, file, access.admin.id)
    if ("error" in saved) return fail(saved.status, saved.error)
    comfyImage = saved.comfyImage
    attestation = saved.attestation
  }
  if (source) {
    const bytes = await readFile(
      join(runtime.store.jobDir(source.job.id), source.file)
    ).catch(() => null)
    if (!bytes) return fail(404, "That output is no longer on disk.")
    try {
      comfyImage = await runtime.client.uploadImage(
        bytes,
        `${source.job.id}-${source.file}`
      )
    } catch (error) {
      return fail(502, (error as Error).message)
    }
    // A generated image keeps the attestation of the face it came from.
    attestation =
      source.job.attestation ??
      attestationRecord(access.admin.id, `jobs/${source.job.id}/${source.file}`)
  }

  const loras = (["lora", "lora2"] as const)
    .map((key) => ({
      name: text(form, key),
      strength: num(form, `${key}Strength`) ?? 0.8,
    }))
    .filter((l) => l.name)
  let input: Partial<WorkflowParams> = {
    prompt: text(form, "prompt"),
    negative: text(form, "negative"),
    model: text(form, "model") || modelDefault,
    loras: loras.length ? loras : undefined,
    width: num(form, "width"),
    height: num(form, "height"),
    steps: num(form, "steps"),
    cfg: num(form, "cfg"),
    seed: num(form, "seed") ?? randomInt(0, 2 ** 47),
    denoise: num(form, "denoise"),
    faceWeight: num(form, "faceWeight"),
    frames: num(form, "frames"),
    fps: num(form, "fps"),
    upscaleBy: num(form, "upscaleBy"),
    image: comfyImage,
    faceDetail: text(form, "faceDetail") === "on",
  }
  if (character)
    input = applyCharacter(
      character,
      longform ? chain.i2v : checkWorkflow,
      input
    ).params
  input.prompt = prompts[0]
  // FaceDetailer only when the Impact Pack nodes are installed.
  if (input.faceDetail && WORKFLOWS[checkWorkflow].faceDetail) {
    const info = await runtime.client.objectInfo().catch(() => ({}))
    input.faceDetail = FACE_DETAIL_NODES.every((n) => n in info)
  }
  if (video) {
    const smooth = await smoothFor(runtime, form)
    if (typeof smooth === "string") return fail(400, smooth)
    input.smooth = smooth
  }
  let params: WorkflowParams
  try {
    params = resolveParams(longform ? chain.t2v : checkWorkflow, input)
  } catch (error) {
    return fail(400, (error as Error).message)
  }
  // LoRA ↔ model architecture (13.65): refuse what cannot apply, record what
  // cannot be verified. Long-form LoRAs ride the continuation model.
  const loraCheck = params.loras?.length
    ? await checkLoras({
        library: runtime.loras,
        client: runtime.client,
        workflow: longform ? chain.i2v : workflowValue,
        model: longform ? input.model : params.model,
        loras: params.loras,
      })
    : { errors: [], warnings: [] }
  if (loraCheck.errors.length) return fail(400, loraCheck.errors.join(" "))
  // The file-name family check (13.60) names the way forward on a mismatch.
  for (const lora of loras) {
    const problem = loraMismatch(
      longform ? workflowValue : checkWorkflow,
      lora.name
    )
    if (problem) return fail(400, problem)
  }
  const shared = {
    labelVisible: text(form, "labelVisible") !== "off",
    attestation,
    character: character
      ? { id: character.id, name: character.name }
      : undefined,
    source: source ? { job: source.job.id, file: source.file } : undefined,
    warnings: loraCheck.warnings.length ? loraCheck.warnings : undefined,
  }

  let steps: JobStep[]
  let longformInfo
  if (longform) {
    const plan = planLongForm({
      clips: num(form, "clips") ?? 3,
      prompts,
      frames: params.frames,
      fps: params.fps,
      crossfade: num(form, "crossfade") ?? 0,
      startImage: Boolean(file),
      family,
    })
    steps = plan.clips.map((clip) => ({
      index: clip.index,
      workflow: clip.workflow,
      prompt: clip.prompt,
      status: "pending",
      image: clip.start === "upload" ? comfyImage : undefined,
      model:
        clip.workflow === chain.t2v
          ? WORKFLOWS[chain.t2v].defaults.model
          : undefined,
      outputs: [],
    }))
    longformInfo = {
      clips: plan.clips.length,
      crossfade: plan.crossfade,
      clipSeconds: plan.clipSeconds,
    }
  } else if (batch) {
    steps = prompts.flatMap((prompt, p) =>
      Array.from({ length: variations }, (_, v) => ({
        index: p * variations + v,
        workflow: workflowValue,
        prompt,
        // Seeds spread far apart so variations really differ.
        seed: params.seed + (p * variations + v) * 7919,
        status: "pending" as const,
        image: comfyImage,
        outputs: [],
      }))
    )
  } else {
    steps = [
      {
        index: 0,
        workflow: workflowValue,
        prompt: params.prompt,
        status: "pending",
        image: comfyImage,
        outputs: [],
      },
    ]
  }
  const job = await runtime.store.add({
    ...shared,
    kind: longform ? "longform" : batch ? "batch" : "single",
    workflow: checkWorkflow,
    params,
    steps,
    outputs: [],
    longform: longformInfo,
  })
  ensureLocalGpuWorker(runtime)
  return NextResponse.json({ job, warnings: shared.warnings })
}

/** Reads LoRA headers through ComfyUI (read-only): one by name, or all. */
async function inspectLoras(
  runtime: ReturnType<typeof localGpuRuntime>,
  form: FormData
) {
  const name = text(form, "name")
  let names: string[]
  if (name) {
    if (!LORA_FILE.test(name) || name.includes(".."))
      return fail(400, "Invalid LoRA file name.")
    names = [name]
  } else {
    try {
      names = modelLists(await runtime.client.objectInfo()).loras
    } catch (error) {
      return fail(502, (error as Error).message)
    }
  }
  const failed: string[] = []
  for (const lora of names.slice(0, 500))
    await runtime.loras
      .inspect(runtime.client, lora)
      .catch((error: Error) => failed.push(`${lora}: ${error.message}`))
  return NextResponse.json({
    library: await runtime.loras.list(),
    failed,
  })
}

const MAX_BATCH = 50
const MIN_FREE_BYTES = 5e9

function uploadedFile(form: FormData): File | null {
  const image = form.get("image")
  return image instanceof File && image.size > 0 ? image : null
}

/** Keeps a local copy, uploads to ComfyUI, and records the attestation. */
/**
 * Smooth motion (13.69) when the form asks for it: the "RIFE VFI" inputs of
 * this ComfyUI, or the reason it cannot run.
 */
async function smoothFor(
  runtime: ReturnType<typeof localGpuRuntime>,
  form: FormData
): Promise<SmoothInputs | undefined | string> {
  if (text(form, "smooth") !== "on") return undefined
  const info = await runtime.client.objectInfo().catch(() => null)
  if (!info)
    return "Cannot reach ComfyUI to set up Smooth motion. Start ComfyUI, or untick Smooth motion."
  return (
    smoothInputs(info) ??
    "Smooth motion needs ComfyUI-Frame-Interpolation (https://github.com/Fannovel16/ComfyUI-Frame-Interpolation) in ComfyUI/custom_nodes. Install it and restart ComfyUI, or untick Smooth motion."
  )
}

async function saveUpload(
  runtime: ReturnType<typeof localGpuRuntime>,
  file: File,
  adminId: string
): Promise<
  | { comfyImage: string; attestation: Attestation }
  | { error: string; status: number }
> {
  const ext = IMAGE_TYPES[file.type]
  if (!ext) return { error: "Upload a PNG, JPEG or WebP image.", status: 400 }
  if (file.size > MAX_UPLOAD)
    return { error: "Images up to 15 MB.", status: 400 }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const name = `${randomUUID()}.${ext}`
  await mkdir(runtime.store.uploadsDir, { recursive: true })
  await writeFile(join(runtime.store.uploadsDir, name), bytes)
  try {
    const comfyImage = await runtime.client.uploadImage(bytes, name)
    return { comfyImage, attestation: attestationRecord(adminId, name) }
  } catch (error) {
    return { error: (error as Error).message, status: 502 }
  }
}

const SOURCES = new Set(["checkpoints", "gguf", "unets"])
const LORA_FILE = /^[\w][\w .()+\-/]{0,199}$/

/** character-save: validated like a submission (minor filter, attestation). */
async function saveCharacter(
  runtime: ReturnType<typeof localGpuRuntime>,
  form: FormData,
  adminId: string
) {
  const name = text(form, "name").slice(0, 60)
  if (!name) return fail(400, "Name the character.")
  const family = text(form, "family")
  if (!SOURCES.has(family)) return fail(400, "Pick the model family.")
  const architecture = text(form, "architecture")
  if (architecture && !isArchitecture(architecture))
    return fail(400, "Unknown architecture.")
  const prompt = text(form, "prompt").slice(0, 2000)
  const check = checkPromptForMinors(prompt)
  if (!check.ok) return fail(400, check.reason)
  const loras = parseLoraLines(text(form, "loras"))
  if (loras.some((l) => !LORA_FILE.test(l.name) || l.name.includes("..")))
    return fail(400, "Invalid LoRA file name.")
  const file = uploadedFile(form)
  if (file && text(form, "attest") !== "yes")
    return fail(400, ATTESTATION_REQUIRED)
  let face
  if (file) {
    const saved = await saveUpload(runtime, file, adminId)
    if ("error" in saved) return fail(saved.status, saved.error)
    face = saved
  }
  const seed = Math.max(
    0,
    Math.floor(num(form, "seed") ?? randomInt(0, 2 ** 47))
  )
  const count = Math.min(64, Math.max(1, Math.floor(num(form, "count") ?? 8)))
  const character = await runtime.characters.add({
    name,
    modelSource: family as Character["modelSource"],
    architecture:
      architecture && isArchitecture(architecture) && architecture !== "unknown"
        ? architecture
        : undefined,
    model: text(form, "model") || undefined,
    loras,
    face,
    prompt,
    negative: text(form, "negative").slice(0, 2000),
    seed:
      text(form, "seedMode") === "variations"
        ? { mode: "variations", seed, count }
        : { mode: "fixed", seed },
    sampler: text(form, "sampler") || undefined,
    scheduler: text(form, "scheduler") || undefined,
    steps: num(form, "steps"),
    cfg: num(form, "cfg"),
  })
  return NextResponse.json({ character })
}

/** Image workflows a scene keyframe can come from (13.66). */
const KEYFRAME_WORKFLOWS: WorkflowId[] = [
  "qwen-edit",
  "z-image",
  "sdxl-faceid",
  "sdxl-t2i",
  "flux-gguf",
]
/** Image-to-video workflows that animate the keyframes. */
const SCENE_VIDEO_WORKFLOWS: WorkflowId[] = [
  "wan22-14b-i2v-lightning",
  "wan22-14b-i2v",
  "wan22-i2v",
  "wan-i2v",
  "minimax-h3-i2v",
]

/**
 * scenes (13.66): one long video from scene lines. Every segment starts from
 * a fresh keyframe of the character: her image LoRA (z-image, SDXL, Flux),
 * or the same person edited into the scene from a reference photo (Qwen
 * Image Edit), then up to `chain` clips continue from last frames.
 */
async function submitScenes(
  runtime: ReturnType<typeof localGpuRuntime>,
  form: FormData,
  adminId: string
) {
  const video = text(form, "videoWorkflow") || "wan22-14b-i2v-lightning"
  const keyframe = text(form, "keyframeWorkflow") || "z-image"
  if (!isWorkflowId(video) || !SCENE_VIDEO_WORKFLOWS.includes(video))
    return fail(400, "Pick an image-to-video model.")
  if (!isWorkflowId(keyframe) || !KEYFRAME_WORKFLOWS.includes(keyframe))
    return fail(400, "Pick how keyframes are made.")
  const target = Number(text(form, "targetSeconds") || 300)
  if (!SCENE_LENGTHS.includes(target as (typeof SCENE_LENGTHS)[number]))
    return fail(400, "Pick a length.")
  const camera = text(form, "camera") || "none"
  if (!isCameraMove(camera)) return fail(400, "Unknown camera move.")
  const characterId = text(form, "character")
  const character = characterId
    ? await runtime.characters.get(characterId)
    : undefined
  if (characterId && !character) return fail(400, "Unknown character.")
  const lines = text(form, "scenes")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const withCharacter = (line: string) =>
    [character?.prompt, line].filter(Boolean).join(", ")
  const clipPrompt = (line: string) =>
    composeVideoPrompt({
      prompt: withCharacter(line),
      motion: text(form, "motion"),
      camera,
    })
  const file = uploadedFile(form)
  const keyframeNeedsImage = Boolean(WORKFLOWS[keyframe].imageKey)
  const face = !file && keyframeNeedsImage ? character?.face : undefined
  const invalid =
    validateSubmission({
      workflow: video,
      prompts: [...lines.map(clipPrompt), text(form, "motion")],
      hasImage: true,
      attested: true,
    }) ??
    validateSubmission({
      workflow: keyframe,
      prompts: lines.map(withCharacter),
      hasImage: Boolean(file || face),
      attested: Boolean(face) || text(form, "attest") === "yes",
    })
  if (invalid)
    return fail(
      400,
      invalid === "This workflow needs an image upload."
        ? "This keyframe source needs a reference photo of the character (upload one, or use a character preset with a face)."
        : invalid
    )
  if (!(await detectFfmpeg()))
    return fail(400, "Long videos need ffmpeg (docs/local-gpu.md).")

  // The clips: video settings, the character's model and LoRAs when they
  // are this architecture, and the form's LoRAs.
  const loras = (["lora", "lora2"] as const)
    .map((key) => ({
      name: text(form, key),
      strength: num(form, `${key}Strength`) ?? 0.8,
    }))
    .filter((l) => l.name)
  let input: Partial<WorkflowParams> = {
    negative: text(form, "negative") || undefined,
    model: text(form, "model") || undefined,
    loras: loras.length ? loras : undefined,
    width: num(form, "width"),
    height: num(form, "height"),
    steps: num(form, "steps"),
    cfg: num(form, "cfg"),
    frames: num(form, "frames"),
    fps: num(form, "fps"),
    seed: num(form, "seed") ?? randomInt(0, 2 ** 47),
  }
  if (character) input = applyCharacter(character, video, input).params
  const smooth = await smoothFor(runtime, form)
  if (typeof smooth === "string") return fail(400, smooth)
  input.smooth = smooth
  let params: WorkflowParams
  try {
    // A placeholder start image: each clip gets its keyframe or last frame.
    params = resolveParams(video, { ...input, image: "artifix/pending.png" })
  } catch (error) {
    return fail(400, (error as Error).message)
  }
  params.image = undefined
  params.prompt = clipPrompt(lines[0] ?? "")

  // The keyframes: the image workflow's own settings at the video's size.
  const keyDefaults = WORKFLOWS[keyframe].defaults
  let keyInput: Partial<WorkflowParams> = {
    ...keyDefaults,
    negative: keyDefaults.negative ?? "",
    width: params.width,
    height: params.height,
    loras: [],
    seed: params.seed,
  }
  if (character)
    keyInput = applyCharacter(character, keyframe, keyInput, () => 0).params
  const { prompt: _p, image: _i, ...keyOverrides } = keyInput
  void _p
  void _i

  const checks = await Promise.all([
    params.loras?.length
      ? checkLoras({
          library: runtime.loras,
          client: runtime.client,
          workflow: video,
          model: params.model,
          loras: params.loras,
        })
      : { errors: [], warnings: [] },
    keyOverrides.loras?.length
      ? checkLoras({
          library: runtime.loras,
          client: runtime.client,
          workflow: keyframe,
          model: keyOverrides.model,
          loras: keyOverrides.loras,
        })
      : { errors: [], warnings: [] },
  ])
  const errors = checks.flatMap((c) => c.errors)
  if (errors.length) return fail(400, errors.join(" "))
  const warnings = checks.flatMap((c) => c.warnings)

  let plan
  try {
    plan = planScenes({
      scenes: lines,
      targetSeconds: target,
      clipSeconds: params.frames / params.fps,
      chain: num(form, "chain") ?? 3,
      crossfade: num(form, "crossfade") ?? 0.5,
    })
  } catch (error) {
    return fail(400, (error as Error).message)
  }
  const short = diskShortfall(
    await freeBytes(runtime.store.dataDir),
    plan.clips,
    "video"
  )
  if (short) return fail(507, short)

  let reference = face?.comfyImage
  let attestation = face?.attestation
  if (file) {
    const saved = await saveUpload(runtime, file, adminId)
    if ("error" in saved) return fail(saved.status, saved.error)
    reference = saved.comfyImage
    attestation = saved.attestation
  }

  const steps: JobStep[] = plan.steps.map((planned, index) =>
    planned.role === "keyframe"
      ? {
          index,
          workflow: keyframe,
          role: "keyframe",
          prompt: withCharacter(planned.prompt),
          status: "pending",
          image: keyframeNeedsImage ? reference : undefined,
          overrides: {
            ...keyOverrides,
            seed: params.seed + 1009 * (planned.segment + 1),
          },
          outputs: [],
        }
      : {
          index,
          workflow: video,
          role: "clip",
          prompt: clipPrompt(planned.prompt),
          status: "pending",
          from: planned.from,
          outputs: [],
        }
  )
  const job = await runtime.store.add({
    kind: "scenes",
    workflow: video,
    params,
    steps,
    outputs: [],
    labelVisible: text(form, "labelVisible") !== "off",
    attestation,
    character: character
      ? { id: character.id, name: character.name }
      : undefined,
    scenes: {
      scenes: plan.scenes,
      clips: plan.clips,
      clipSeconds: params.frames / params.fps,
      transitions: plan.transitions,
      targetSeconds: target,
    },
    warnings: warnings.length ? warnings : undefined,
  })
  ensureLocalGpuWorker(runtime)
  return NextResponse.json({
    job,
    plan: {
      clips: plan.clips,
      segments: plan.segments,
      scenes: plan.scenes,
      totalSeconds: plan.totalSeconds,
    },
    warnings: job.warnings,
  })
}

/**
 * LoRA training from photos (13.68): start (photos + names + attestation),
 * cancel, retry, install a checkpoint into ComfyUI's LoRA folder, log tail.
 */
async function trainingAction(
  runtime: ReturnType<typeof localGpuRuntime>,
  form: FormData,
  action: string,
  adminId: string
) {
  const trainer = runtime.trainer
  if (!trainer) return fail(503, runtime.trainerOff ?? "Training is off.")
  const id = text(form, "id")
  try {
    if (action === "train-start") {
      if (text(form, "attest") !== "yes") return fail(400, ATTESTATION_REQUIRED)
      const classWord = text(form, "classWord") || "woman"
      if (!(CLASS_WORDS as readonly string[]).includes(classWord))
        return fail(400, "Pick woman, man or person.")
      const files = form
        .getAll("photos")
        .filter((f): f is File => f instanceof File && f.size > 0)
      const photos: PhotoUpload[] = []
      for (const file of files) {
        const ext = IMAGE_TYPES[file.type]
        if (!ext) return fail(400, `${file.name}: upload PNG, JPEG or WebP.`)
        if (file.size > MAX_UPLOAD)
          return fail(400, `${file.name}: images up to 15 MB.`)
        photos.push({
          bytes: new Uint8Array(await file.arrayBuffer()),
          ext: ext as PhotoUpload["ext"],
        })
      }
      // Training needs the whole GPU: never while a job is in ComfyUI.
      const busy = (await runtime.store.list()).some((j) =>
        j.steps.some((s) => s.status === "submitted")
      )
      if (busy)
        return fail(
          409,
          "A job is running in ComfyUI. Let it finish (or cancel it), then start the training."
        )
      await runtime.client.free().catch(() => {})
      const training = await trainer.start({
        name: text(form, "name").toLowerCase(),
        trigger: text(form, "trigger").toLowerCase(),
        classWord: classWord as ClassWord,
        photos,
        adminId,
        attestation: ATTESTATION_STATEMENT,
        autoCaption: text(form, "autoCaption") !== "off",
      })
      return NextResponse.json({ training })
    }
    if (action === "train-cancel")
      return (await trainer.cancel(id))
        ? NextResponse.json({ ok: true })
        : fail(409, "That training is not running.")
    if (action === "train-retry") {
      await runtime.client.free().catch(() => {})
      return (await trainer.retry(id))
        ? NextResponse.json({ ok: true })
        : fail(409, "Only failed, canceled or interrupted trainings retry.")
    }
    if (action === "train-install") {
      const installed = await trainer.install(id, text(form, "checkpoint"))
      // The new LoRA is read at once, so the pickers know its architecture.
      await runtime.loras.inspect(runtime.client, installed).catch(() => null)
      return NextResponse.json({ installed })
    }
    if (action === "train-log")
      return NextResponse.json({ log: await trainer.logTail(id) })
  } catch (error) {
    return fail(400, (error as Error).message)
  }
  return fail(400, "Unknown action.")
}
