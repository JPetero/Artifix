import { NextResponse } from "next/server"

import { hardwareSummary } from "@/lib/local-gpu/hardware"

import { getModel } from "@/generation/catalog"
import { ADMIN_WRITE_LIMIT } from "@/lib/admin/guard"
import type { PricingRules } from "@/lib/billing/price"
import { getPricingTable } from "@/lib/billing/pricing-table"
import { getCollections } from "@/lib/db/collections"
import { detectFfmpeg } from "@/lib/local-gpu/ffmpeg"
import { localGpuAvailability } from "@/lib/local-gpu/config"
import { localGpuRuntime } from "@/lib/local-gpu/server"
import {
  LOCAL_MOVIE_DISCLAIMER,
  MOVIE_DISCLAIMER,
  type MovieConfig,
} from "@/lib/movies/config"
import { costPreview } from "@/lib/movies/cost"
import {
  MOVIE_JOB_ID,
  resetForRetry,
  WORKING,
  type MovieInput,
  type MovieJob,
} from "@/lib/movies/jobs"
import {
  continuityPlan,
  MAX_REFERENCES,
  type ShotModel,
} from "@/lib/movies/models"
import { localVoices, musicFiles, pickName } from "@/lib/movies/local-audio"
import { parseEditedScenes } from "@/lib/movies/plan"
import {
  availableShotModels,
  movieAccess,
  movieRuntime,
  planScenes,
} from "@/lib/movies/server"
import { isProviderConfigured } from "@/lib/providers/config"
import { consumeRateLimit } from "@/lib/rate-limit"

/**
 * /api/admin/movies (decision 13.43): the admin movie creator.
 * GET: jobs (with the cost preview), shot models, library images, setup.
 * POST (JSON): action plan | save | render | cancel | retry.
 * Admin + verified 2FA only, never in production. Shots are ordinary
 * generations as the admin (waived); the preview shows their list price.
 */

export const dynamic = "force-dynamic"

const MIN_SECONDS = 10
const MAX_SECONDS = 60 * 60

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

function preview(job: MovieJob, models: ShotModel[], rules: PricingRules) {
  const model = models.find((m) => m.id === job.input.modelId)
  if (!model) return null
  const inputs = continuityPlan(model, job.scenes.length, {
    references: job.input.references.length,
    lastFrame: job.input.lastFrame,
  })
  return {
    ...costPreview({
      entry: model.local ? null : getModel(model.id),
      model,
      scenes: job.scenes,
      inputs,
      resolution: job.input.resolution ?? undefined,
      aspect: job.input.aspect,
      narration: { on: job.input.narration && Boolean(job.input.voiceId) },
      music: job.input.music,
      rules,
    }),
    inputs,
  }
}

function summary(job: MovieJob, models: ShotModel[], rules: PricingRules) {
  const shotsDone = job.scenes.filter(
    (s) => job.shots[s.id]?.status === "done"
  ).length
  return {
    ...job,
    progress: { shots: shotsDone, total: job.scenes.length },
    preview: preview(job, models, rules),
  }
}

async function libraryImages(adminId: string) {
  const { uploads } = await getCollections()
  const rows = await uploads
    .find(
      { userId: adminId, kind: "image", status: "complete" },
      { projection: { publicUrl: 1, name: 1 } }
    )
    .sort({ createdAt: -1 })
    .limit(80)
    .toArray()
  return rows
    .filter((r) => !r.name?.startsWith("Movie frame"))
    .map((r) => ({ url: r.publicUrl, name: r.name ?? "Upload" }))
}

export async function GET() {
  const access = await movieAccess()
  if (!access.ok) return fail(access.status, access.message)
  const runtime = movieRuntime(access.config)
  const rules = await getPricingTable()
  const models = availableShotModels(rules, access.config.localOnly)
  const jobs = await runtime.store.list()
  if (jobs.some((j) => WORKING.includes(j.status))) void runtime.worker.kick()
  const [ffmpeg, images, voices, music, hardware] = await Promise.all([
    detectFfmpeg(),
    libraryImages(access.admin.id).catch(() => []),
    localVoices(access.config),
    musicFiles(access.config),
    hardwareSummary(),
  ])
  return NextResponse.json(
    {
      jobs: jobs.map((j) => summary(j, models, rules)),
      models,
      images,
      setup: {
        ffmpeg: ffmpeg?.source ?? null,
        planner: access.config.openai ? "openai" : "heuristic",
        elevenlabs:
          !access.config.localOnly && isProviderConfigured("elevenlabs"),
        localGpu: localGpuAvailability().ok,
        localOnly: access.config.localOnly,
        voices,
        music,
        voicesDir: access.config.voicesDir,
        musicDir: access.config.musicDir,
        hardware,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}

type Body = Record<string, unknown>

async function parseInput(
  body: Body,
  adminId: string,
  models: ShotModel[],
  config: MovieConfig
): Promise<MovieInput | string> {
  const idea = String(body.idea ?? "").trim()
  if (!idea || idea.length > 2000)
    return "Write the idea (up to 2,000 characters)."
  const style = String(body.style ?? "")
    .trim()
    .slice(0, 300)
  const targetSeconds = Math.round(Number(body.targetMinutes) * 60)
  if (!(targetSeconds >= MIN_SECONDS && targetSeconds <= MAX_SECONDS))
    return "Pick a length from 10 seconds to 60 minutes."
  const aspect = body.aspect === "9:16" ? "9:16" : "16:9"
  const model = models.find((m) => m.id === body.modelId)
  if (!model) return "Pick an enabled video model."
  const resolution =
    typeof body.resolution === "string" &&
    model.resolutions.includes(body.resolution)
      ? body.resolution
      : model.defaultResolution
  const wanted = Array.isArray(body.references)
    ? body.references.filter((r): r is string => typeof r === "string")
    : []
  if (wanted.length > MAX_REFERENCES)
    return `Up to ${MAX_REFERENCES} reference images.`
  const owned = new Set((await libraryImages(adminId)).map((i) => i.url))
  if (!wanted.every((url) => owned.has(url)))
    return "References must be images from your library uploads."
  const narration = body.narration === true
  const voiceId = String(body.voiceId ?? "")
    .trim()
    .slice(0, 100)
  if (narration && !voiceId) return "Pick a narration voice."
  // Local-only (13.44): a Piper voice and your own music file, never ElevenLabs.
  let musicFile: string | undefined
  if (config.localOnly) {
    if (narration && !pickName(voiceId, await localVoices(config)))
      return "Pick an installed local voice."
    if (body.music === true) {
      const picked = pickName(body.musicFile, await musicFiles(config))
      if (!picked)
        return "Pick a music file from the music folder, or turn music off."
      musicFile = picked
    }
  }
  const crossfade = Math.max(0, Math.min(1, Number(body.crossfade) || 0))
  return {
    idea,
    style,
    targetSeconds,
    aspect,
    modelId: model.id,
    resolution,
    references: model.local ? [] : wanted,
    lastFrame: body.lastFrame !== false,
    crossfade,
    music: body.music === true,
    narration,
    voiceId,
    captions: body.captions === true,
    ...(config.localOnly ? { audioSource: "local" as const, musicFile } : {}),
  }
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin || origin !== new URL(request.url).origin)
    return fail(403, "Cross-origin request refused.")
  const access = await movieAccess()
  if (!access.ok) return fail(access.status, access.message)
  const limit = await consumeRateLimit(ADMIN_WRITE_LIMIT, access.admin.id)
  if (!limit.allowed) return fail(429, "Too many changes in a minute.")
  const runtime = movieRuntime(access.config)
  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return fail(400, "Send JSON.")
  }
  const rules = await getPricingTable()
  const models = availableShotModels(rules, access.config.localOnly)
  const disclaimer = access.config.localOnly
    ? LOCAL_MOVIE_DISCLAIMER
    : MOVIE_DISCLAIMER

  if (body.action === "plan") {
    const input = await parseInput(body, access.admin.id, models, access.config)
    if (typeof input === "string") return fail(400, input)
    const model = models.find((m) => m.id === input.modelId)!
    const planned = await planScenes(access.config, {
      idea: input.idea,
      style: input.style,
      targetSeconds: input.targetSeconds,
      range: model.range,
      narration: input.narration || input.captions,
    })
    const job = await runtime.store.add({
      adminId: access.admin.id,
      input,
      planner: planned.planner,
      scenes: planned.scenes,
      shots: {},
      narration: {},
      outputs: [],
    })
    return NextResponse.json({ id: job.id })
  }

  const id = typeof body.id === "string" ? body.id : ""
  if (!MOVIE_JOB_ID.test(id)) return fail(400, "Unknown job.")

  if (body.action === "save" || body.action === "render") {
    const current = await runtime.store.get(id)
    if (!current) return fail(404, "Unknown job.")
    const model = models.find((m) => m.id === current.input.modelId)
    if (!model) return fail(400, "That model is no longer available.")
    const scenes =
      body.scenes === undefined
        ? current.scenes
        : parseEditedScenes(body.scenes, model.range)
    if (!scenes)
      return fail(400, "Every scene needs a prompt (and a duration).")
    if (body.action === "render") {
      if (body.disclaimer !== true) return fail(400, `Confirm: ${disclaimer}`)
      if (!(await detectFfmpeg()))
        return fail(
          400,
          "Assembly needs ffmpeg. Install it or set LOCAL_GPU_FFMPEG."
        )
    }
    let error = ""
    const job = await runtime.store.update(id, (j) => {
      if (j.status !== "draft")
        return void (error = "The plan is locked once rendering starts.")
      j.scenes = scenes
      if (body.action === "render") {
        j.disclaimer = {
          statement: disclaimer,
          acceptedAt: new Date().toISOString(),
          adminId: access.admin.id,
        }
        j.status = "queued"
      }
    })
    if (error) return fail(409, error)
    if (job?.status === "queued") void runtime.worker.kick()
    return NextResponse.json({ ok: true })
  }

  if (body.action === "cancel") {
    const job = await runtime.store.update(id, (j) => {
      if (WORKING.includes(j.status)) j.status = "canceled"
    })
    if (job?.status !== "canceled")
      return fail(409, "Cannot cancel this job now.")
    runtime.worker.stop(id)
    const local = localGpuAvailability()
    if (job.localJobId && local.ok)
      await localGpuRuntime(local.config)
        .runner.cancel(job.localJobId)
        .catch(() => false)
    return NextResponse.json({ ok: true })
  }

  if (body.action === "retry") {
    const job = await runtime.store.update(id, (j) => {
      if (j.status === "failed" || j.status === "canceled") resetForRetry(j)
    })
    if (job?.status !== "queued") return fail(409, "Cannot retry this job now.")
    void runtime.worker.kick()
    return NextResponse.json({ ok: true })
  }

  return fail(400, "Unknown action.")
}
