import { NextResponse } from "next/server"

import { hardwareSummary } from "@/lib/local-gpu/hardware"

import { ADMIN_WRITE_LIMIT } from "@/lib/admin/guard"
import {
  CAPTION_PRESETS,
  PLATFORMS,
  type CaptionPreset,
  type Platform,
} from "@/lib/clipper/captions"
import { RIGHTS_STATEMENT } from "@/lib/clipper/config"
import {
  CLIPPER_JOB_ID,
  retryStatus,
  WORKING,
  type ClipperJob,
} from "@/lib/clipper/jobs"
import { clampPlanOptions } from "@/lib/clipper/planner"
import { MUSIC_MOOD_IDS, type MusicMood } from "@/lib/clipper/music"
import { clipperAccess, clipperRuntime } from "@/lib/clipper/server"
import { TONE_IDS, type Tone } from "@/lib/clipper/shorts"
import { normalizeSourceUrl } from "@/lib/clipper/source"
import { detectFfmpeg } from "@/lib/local-gpu/ffmpeg"
import { consumeRateLimit } from "@/lib/rate-limit"

/**
 * /api/admin/clipper (decision 13.42): the admin-local AI clipper.
 * GET: jobs plus setup (ffmpeg, faster-whisper, planner).
 * POST (JSON): action link | render | cancel | retry. Uploads go to
 * ./upload (a raw body, outside the proxy's body limit).
 * Admin + verified 2FA only, never in production, 0 credits.
 */

export const dynamic = "force-dynamic"

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

/** The UI needs no word list; it gets the transcript text length only. */
function summary(job: ClipperJob) {
  const { transcript, ...rest } = job
  return {
    ...rest,
    transcript: transcript
      ? { language: transcript.language, words: transcript.words.length }
      : null,
  }
}

export async function GET() {
  const access = await clipperAccess()
  if (!access.ok) return fail(access.status, access.message)
  const runtime = clipperRuntime(access.config)
  const jobs = await runtime.store.list()
  if (jobs.some((j) => WORKING.includes(j.status))) void runtime.worker.kick()
  const [ffmpeg, whisper, hardware] = await Promise.all([
    detectFfmpeg(),
    runtime.worker.checkWhisper(),
    hardwareSummary(),
  ])
  return NextResponse.json(
    {
      jobs: jobs.map(summary),
      setup: {
        ffmpeg: ffmpeg?.source ?? null,
        whisper,
        planner: access.config.openai ? "openai" : "heuristic",
        model: access.config.whisperModel,
        hardware,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin || origin !== new URL(request.url).origin)
    return fail(403, "Cross-origin request refused.")
  const access = await clipperAccess()
  if (!access.ok) return fail(access.status, access.message)
  const limit = await consumeRateLimit(ADMIN_WRITE_LIMIT, access.admin.id)
  if (!limit.allowed) return fail(429, "Too many changes in a minute.")
  const runtime = clipperRuntime(access.config)
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return fail(400, "Send JSON.")
  }
  const id = typeof body.id === "string" ? body.id : ""

  if (body.action === "link") {
    if (body.rights !== true) return fail(400, `Confirm: ${RIGHTS_STATEMENT}`)
    const normalized = normalizeSourceUrl(String(body.url ?? ""))
    if (!normalized.ok) return fail(400, normalized.error)
    const job = await runtime.store.add({
      id: runtime.store.newId(),
      source: {
        kind: "url",
        name: new URL(normalized.url).hostname,
        url: normalized.url,
      },
      rights: {
        statement: RIGHTS_STATEMENT,
        acceptedAt: new Date().toISOString(),
        adminId: access.admin.id,
      },
      options: clampPlanOptions(asOptions(body.options)),
      clips: [],
      outputs: [],
    })
    void runtime.worker.kick()
    return NextResponse.json({ id: job.id })
  }

  if (!CLIPPER_JOB_ID.test(id)) return fail(400, "Unknown job.")

  if (body.action === "cancel") {
    const job = await runtime.store.update(id, (j) => {
      if (WORKING.includes(j.status)) j.status = "canceled"
    })
    if (job?.status !== "canceled")
      return fail(409, "Cannot cancel this job now.")
    runtime.worker.stop(id)
    return NextResponse.json({ ok: true })
  }

  if (body.action === "retry") {
    const job = await runtime.store.update(id, (j) => {
      if (j.status === "failed" || j.status === "canceled") {
        j.status = retryStatus(j)
        delete j.error
      }
    })
    if (!job || !WORKING.includes(job.status))
      return fail(409, "Cannot retry this job now.")
    void runtime.worker.kick()
    return NextResponse.json({ ok: true })
  }

  if (body.action === "render") {
    const captions = String(body.captions ?? "bold")
    const platform = String(body.platform ?? "tiktok")
    if (
      captions !== "none" &&
      !CAPTION_PRESETS.includes(captions as CaptionPreset)
    )
      return fail(400, "Unknown caption preset.")
    if (!PLATFORMS.includes(platform as Platform))
      return fail(400, "Unknown platform.")
    const clipIds = Array.isArray(body.clipIds)
      ? body.clipIds.filter((c): c is string => typeof c === "string")
      : []
    const edits = new Map<string, { start: number; end: number }>()
    for (const e of Array.isArray(body.edits) ? body.edits : []) {
      const edit = e as { id?: unknown; start?: unknown; end?: unknown }
      if (
        typeof edit.id === "string" &&
        typeof edit.start === "number" &&
        typeof edit.end === "number"
      )
        edits.set(edit.id, { start: edit.start, end: edit.end })
    }
    let error = ""
    const job = await runtime.store.update(id, (j) => {
      if (j.status !== "ready" && j.status !== "done")
        return void (error = "Wait for the plan before rendering.")
      const picked = clipIds.filter((c) => j.clips.some((k) => k.id === c))
      if (!picked.length) return void (error = "Pick at least one clip.")
      const duration = j.probe?.duration ?? 0
      for (const [clipId, edit] of edits) {
        const length = edit.end - edit.start
        if (
          edit.start < 0 ||
          edit.end > duration + 0.5 ||
          length < 3 ||
          length > 180
        )
          return void (error = `Clip ${clipId}: keep 3–180 s inside the source.`)
      }
      for (const clip of j.clips) {
        const edit = edits.get(clip.id)
        if (!edit) continue
        clip.start = Math.round(edit.start * 100) / 100
        clip.end = Math.round(edit.end * 100) / 100
      }
      j.render = {
        clipIds: picked,
        captions: captions as CaptionPreset | "none",
        platform: platform as Platform,
        reframe: body.reframe === "original" ? "original" : "vertical",
        fade: body.fade === true,
        style: body.style === "short" ? "short" : "plain",
        layout:
          body.layout === "crop" || body.layout === "blur" ? body.layout : "focus",
        tone: TONE_IDS.includes(body.tone as Tone)
          ? (body.tone as Tone)
          : "auto",
        music:
          body.music === "none" ||
          MUSIC_MOOD_IDS.includes(body.music as MusicMood)
            ? (body.music as MusicMood | "none")
            : "auto",
        done: [],
      }
      j.outputs = []
      j.status = "rendering"
    })
    if (!job) return fail(404, "Unknown job.")
    if (error) return fail(400, error)
    void runtime.worker.kick()
    return NextResponse.json({ ok: true })
  }

  return fail(400, "Unknown action.")
}

function asOptions(value: unknown) {
  const v = (value ?? {}) as Record<string, unknown>
  const n = (x: unknown) => (typeof x === "number" ? x : Number(x))
  return {
    count: n(v.count),
    minSeconds: n(v.minSeconds),
    maxSeconds: n(v.maxSeconds),
  }
}
