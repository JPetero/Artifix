"use client"

import {
  historyFailed,
  historyFiles,
  type ComfyHistoryEntry,
  type SystemStats,
} from "@/lib/local-gpu/comfy-client"
import { hdReady, smoothInputs } from "@/lib/local-gpu/workflows"

import { explainEngineFailure } from "./diagnose"
import { localWorkflow, type LocalJob } from "./local-plan"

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

export async function checkEngine(base: string): Promise<EngineStatus> {
  try {
    const stats = await json<SystemStats>(base, "/system_stats")
    const device = stats.devices?.[0]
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
  if (job.output === "image") return { hd: hdReady(info) }
  return { hd: hdReady(info), smooth: smoothInputs(info) ?? undefined }
}

export type LocalProgress = "uploading" | "queued" | "running" | "downloading"

/**
 * Runs one job on the user's ComfyUI and answers the output as a File.
 * Aborting interrupts the prompt there. Videos can take many minutes on a
 * modest PC, so there is no overall timeout, only a check every 3 s.
 */
export async function runLocalJob(
  base: string,
  job: LocalJob,
  options: { signal?: AbortSignal; onProgress?: (step: LocalProgress) => void }
): Promise<File> {
  const { signal, onProgress } = options
  const jobId = crypto.randomUUID()
  let image: string | null = null
  if (job.imageUrl) {
    onProgress?.("uploading")
    const source = await fetch(job.imageUrl, { signal })
    if (!source.ok) throw new Error("Could not read the reference image.")
    const form = new FormData()
    form.append("image", await source.blob(), `${jobId}.png`)
    form.append("type", "input")
    form.append("subfolder", "artifix")
    form.append("overwrite", "true")
    const uploaded = await json<{ name: string; subfolder?: string }>(
      base,
      "/upload/image",
      { method: "POST", body: form, signal }
    )
    image = uploaded.subfolder
      ? `${uploaded.subfolder}/${uploaded.name}`
      : uploaded.name
  }
  const workflow = localWorkflow(
    job,
    image,
    1 + Math.floor(Math.random() * 1_000_000),
    jobId,
    await finishingPasses(base, job, signal)
  )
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
      const file = historyFiles(entry).find((f) =>
        job.output === "video"
          ? /\.(mp4|webm|mov)$/i.test(f.filename)
          : /\.(png|jpe?g|webp)$/i.test(f.filename)
      )
      if (!file) {
        if (entry.status?.completed)
          throw new Error("The job finished without a file.")
        continue
      }
      onProgress?.("downloading")
      const query = new URLSearchParams({
        filename: file.filename,
        subfolder: file.subfolder ?? "",
        type: file.type ?? "output",
      })
      const view = await call(base, `/view?${query}`, { signal }, 300_000)
      if (!view.ok) throw new Error("Could not download the result.")
      const blob = await view.blob()
      const type =
        blob.type && blob.type !== "application/octet-stream"
          ? blob.type
          : job.output === "video"
            ? "video/mp4"
            : "image/png"
      return new File([blob], file.filename, { type })
    }
  } finally {
    signal?.removeEventListener("abort", interrupt)
  }
}
