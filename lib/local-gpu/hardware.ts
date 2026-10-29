import { execFile } from "node:child_process"
import { cpus, totalmem } from "node:os"

/**
 * This PC's hardware and the settings that suit it (decision 13.45). Quality
 * comes first (decision 13.50): every tier renders the same models, steps
 * and resolutions; the tier only changes how memory is shared (GPU, RAM,
 * processor), which sets the speed. A weak PC takes longer, never worse.
 * Read once per process (`nvidia-smi`, a 4 s cap).
 *
 * Tiers, by VRAM: `cpu` (no NVIDIA GPU: everything runs on the processor and
 * system RAM, slowly), `low` (< 6 GB), `standard` (6–11 GB, e.g. RTX 4060
 * 8 GB), `high` (≥ 12 GB). RAM sets how much ComfyUI may keep cached.
 */

export type HardwareTier = "cpu" | "low" | "standard" | "high"

export type Hardware = {
  gpu: { name: string; vramMb: number } | null
  ramMb: number
  cores: number
  tier: HardwareTier
}

export type Recommendations = {
  /** ComfyUI launch flags for this tier. */
  comfyFlags: string[]
  /** faster-whisper device and model for the clipper. */
  whisper: { device: "cuda" | "cpu"; model: string }
  /** The clipper's video encoder. */
  encoder: "h264_nvenc" | "libx264"
  /** Plain-language speed note shown in the tools; null when nothing to say. */
  notice: string | null
}

export function tierFor(gpu: Hardware["gpu"]): HardwareTier {
  if (!gpu) return "cpu"
  if (gpu.vramMb < 6000) return "low"
  if (gpu.vramMb < 12000) return "standard"
  return "high"
}

/** Parses `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` (first GPU). */
export function parseNvidiaSmi(output: string): Hardware["gpu"] {
  const line = output.trim().split(/\r?\n/)[0]
  if (!line) return null
  const [name, mem] = line.split(",").map((part) => part.trim())
  const vramMb = Number(mem)
  return name && Number.isFinite(vramMb) && vramMb > 0 ? { name, vramMb } : null
}

/** Settings per tier: same quality everywhere, memory flags per tier. */
export function recommend(hw: Hardware): Recommendations {
  const ramGb = hw.ramMb / 1024
  // Keep a quarter of RAM (2–8 GB) free for Windows and the app.
  const keepFreeGb = Math.max(2, Math.min(8, Math.round(ramGb / 4)))
  const base = [
    "--listen",
    "127.0.0.1",
    "--port",
    "8188",
    "--disable-partner-nodes",
    "--cache-ram",
    String(keepFreeGb),
  ]
  if (hw.tier === "cpu")
    return {
      comfyFlags: [...base, "--cpu"],
      whisper: { device: "cpu", model: "large-v3" },
      encoder: "libx264",
      notice:
        "No NVIDIA graphics card found, so this PC uses its processor and memory instead. Results are the same quality, just much slower: expect up to an hour per image and overnight runs for video.",
    }
  const gpuFlags = [
    ...base,
    "--enable-dynamic-vram",
    "--async-offload",
    "2",
    "--reserve-vram",
    hw.tier === "low" ? "0.4" : "0.6",
    // At 16 GB of RAM or less, pinned (page-locked) memory leaves too little
    // for Windows while a big model is staged, and the PC swaps (13.85,
    // after SimpliGen's launcher).
    ...(ramGb <= 16.5 ? ["--disable-pinned-memory"] : []),
  ]
  return {
    comfyFlags: gpuFlags,
    whisper: { device: "cuda", model: "large-v3" },
    encoder: "h264_nvenc",
    notice:
      hw.tier === "low"
        ? "This graphics card has under 6 GB of memory. Quality is unchanged; models share system memory, so jobs take longer."
        : ramGb < 16
          ? "Under 16 GB of system memory: close other apps during video jobs. More RAM or VRAM makes jobs faster, not better."
          : null,
  }
}

let cached: Promise<Hardware> | undefined

export function detectHardware(): Promise<Hardware> {
  cached ??= new Promise((resolve) => {
    const finish = (gpu: Hardware["gpu"]) =>
      resolve({
        gpu,
        ramMb: Math.round(totalmem() / 1024 / 1024),
        cores: cpus().length,
        tier: tierFor(gpu),
      })
    try {
      execFile(
        "nvidia-smi",
        ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
        { timeout: 4000, windowsHide: true },
        (error, stdout) => finish(error ? null : parseNvidiaSmi(stdout))
      )
    } catch {
      finish(null)
    }
  })
  return cached
}

/** What the tools' setup panels show: the PC, its tier and the speed note. */
export async function hardwareSummary(): Promise<{
  summary: string
  tier: HardwareTier
  notice: string | null
}> {
  const hw = await detectHardware()
  return {
    summary: describeHardware(hw),
    tier: hw.tier,
    notice: recommend(hw).notice,
  }
}

/** One line for the tools' setup panels. */
export function describeHardware(hw: Hardware): string {
  const gpu = hw.gpu
    ? `${hw.gpu.name} (${Math.round(hw.gpu.vramMb / 1024)} GB)`
    : "no NVIDIA GPU (processor only)"
  return `${gpu} · ${Math.round(hw.ramMb / 1024)} GB RAM · ${hw.cores} CPU threads`
}
