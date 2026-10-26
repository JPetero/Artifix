import { randomInt, randomUUID } from "node:crypto"
import { mkdir, statfs, writeFile } from "node:fs/promises"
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
import { JOB_ID, type JobStep } from "@/lib/local-gpu/jobs"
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
import { checkPromptForMinors } from "@/lib/local-gpu/prompt-filter"
import {
  ATTESTATION_REQUIRED,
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
  WORKFLOW_IDS,
  WORKFLOWS,
  type WorkflowId,
  type WorkflowParams,
} from "@/lib/local-gpu/workflows"
import { consumeRateLimit } from "@/lib/rate-limit"

/**
 * /api/admin/local-gpu (decision 13.41): the Local GPU studio's API. Admin
 * with verified 2FA only, never in production, ComfyUI at LOCAL_GPU_URL.
 * GET: jobs (+ connection, models and missing nodes with ?status=1).
 * POST (multipart): action submit | longform | cancel | retry |
 * character-save | character-delete.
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
  if (jobs.some((j) => ["queued", "running", "stitching"].includes(j.status)))
    ensureLocalGpuWorker(runtime)
  const ffmpeg = await detectFfmpeg()
  const body: Record<string, unknown> = {
    jobs,
    characters: await runtime.characters.list(),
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
  if (action === "character-save")
    return saveCharacter(runtime, form, access.admin.id)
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
  const characterId = text(form, "character")
  const character = characterId
    ? await runtime.characters.get(characterId)
    : undefined
  if (characterId && !character) return fail(400, "Unknown character.")
  let prompts =
    longform || batch
      ? text(form, "prompts")
          .split(/\r?\n/)
          .filter((p) => p.trim())
      : [text(form, "prompt")]
  if (character)
    prompts = prompts.map((p) =>
      [character.prompt, p].filter(Boolean).join(", ")
    )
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
    hasImage: Boolean(file || characterFace),
    attested: Boolean(characterFace) || text(form, "attest") === "yes",
  })
  if (invalid) return fail(400, invalid)
  const ffmpeg = await detectFfmpeg()
  const video = longform || WORKFLOWS[workflowValue].output === "video"
  if (video && !ffmpeg)
    return fail(
      400,
      "Video jobs need ffmpeg for the AI-generated label and stitching. Install ffmpeg or set LOCAL_GPU_FFMPEG (docs/local-gpu.md)."
    )

  let comfyImage: string | undefined = characterFace?.comfyImage
  let attestation = characterFace?.attestation
  if (file) {
    const saved = await saveUpload(runtime, file, access.admin.id)
    if ("error" in saved) return fail(saved.status, saved.error)
    comfyImage = saved.comfyImage
    attestation = saved.attestation
  }

  const loraName = text(form, "lora")
  const loraProblem = loraName
    ? loraMismatch(longform ? workflowValue : checkWorkflow, loraName)
    : null
  if (loraProblem) return fail(400, loraProblem)
  if (batch || longform) {
    const free = await freeBytes(runtime.store.dataDir)
    if (free !== null && free < MIN_FREE_BYTES)
      return fail(
        507,
        `Only ${(free / 1e9).toFixed(1)} GB free on the output drive; free at least 5 GB before a batch.`
      )
  }
  let input: Partial<WorkflowParams> = {
    prompt: text(form, "prompt"),
    negative: text(form, "negative"),
    model: text(form, "model") || modelDefault,
    loras: loraName
      ? [{ name: loraName, strength: num(form, "loraStrength") ?? 0.8 }]
      : undefined,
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
  let params: WorkflowParams
  try {
    params = resolveParams(longform ? chain.t2v : checkWorkflow, input)
  } catch (error) {
    return fail(400, (error as Error).message)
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
    const variations = Math.round(
      Math.min(20, Math.max(1, num(form, "variations") ?? 4))
    )
    if (prompts.length * variations > MAX_BATCH)
      return fail(
        400,
        `Keep a batch to ${MAX_BATCH} items (prompts × variations).`
      )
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
    kind: longform ? "longform" : batch ? "batch" : "single",
    workflow: checkWorkflow,
    params,
    steps,
    outputs: [],
    labelVisible: text(form, "labelVisible") !== "off",
    attestation,
    character: character
      ? { id: character.id, name: character.name }
      : undefined,
    longform: longformInfo,
  })
  ensureLocalGpuWorker(runtime)
  return NextResponse.json({ job })
}

const MAX_BATCH = 50
const MIN_FREE_BYTES = 5e9

/** Free bytes on the drive holding the job folder; null when unknown. */
async function freeBytes(dir: string): Promise<number | null> {
  try {
    await mkdir(dir, { recursive: true })
    const info = await statfs(dir)
    return info.bavail * info.bsize
  } catch {
    return null
  }
}

function uploadedFile(form: FormData): File | null {
  const image = form.get("image")
  return image instanceof File && image.size > 0 ? image : null
}

/** Keeps a local copy, uploads to ComfyUI, and records the attestation. */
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
