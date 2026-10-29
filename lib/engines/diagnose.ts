/**
 * Plain-language diagnosis of local engine (ComfyUI) failures, shared by the
 * admin runner and the browser "Your PC" engine (decision 13.85). After
 * SimpliGen's engine problem registry: each known failure gets a title, how
 * bad it is and the fix the user can act on. Our own wording and rules.
 * Pure and client-safe.
 */

export type EngineProblem = {
  id: string
  /** blocking: nothing runs until fixed; degraded: this job failed, others may work. */
  severity: "blocking" | "degraded"
  title: string
  fix: string
}

type Rule = EngineProblem & { test: RegExp }

/** Most specific first: the first rule that matches wins. */
const RULES: readonly Rule[] = [
  {
    id: "gpu-out-of-memory",
    severity: "degraded",
    test: /out of memory|OutOfMemory|allocation on device|CUBLAS_STATUS_ALLOC_FAILED/i,
    title: "The GPU ran out of memory.",
    fix: "Lower the resolution or frame count, turn off the 1080p upscale, close other GPU apps, or start ComfyUI with --lowvram, then retry.",
  },
  {
    id: "pc-out-of-memory",
    severity: "degraded",
    test: /DefaultCPUAllocator: not enough memory|paging file is too small|WinError 1455|MemoryError|Unable to allocate [\d.]+ ?[GM]iB/i,
    title: "The PC ran out of RAM.",
    fix: "Close other apps (browsers use a lot), make the Windows page file larger (System → Advanced → Performance → Virtual memory), or use a smaller model. 32 GB of RAM fixes this for big video models.",
  },
  {
    id: "driver-too-old",
    severity: "blocking",
    test: /driver on your system is too old|CUDA driver version is insufficient|found no NVIDIA driver/i,
    title: "The NVIDIA driver is too old for this engine.",
    fix: "Update the NVIDIA driver (GeForce Experience or nvidia.com/drivers), restart the PC, then start the engine again.",
  },
  {
    id: "vc-runtime-missing",
    severity: "blocking",
    test: /WinError 126[^\n]*torch[\\/]lib|WinError 1114[^\n]*c10\.dll|vcruntime140\S*\.dll/i,
    title: "Windows is missing the Microsoft Visual C++ runtime.",
    fix: "Install the latest Visual C++ Redistributable (x64) from Microsoft, restart the PC, then start the engine again.",
  },
  {
    id: "torch-broken",
    severity: "blocking",
    test: /partially initialized module 'torch'|No module named 'torch'|torch\._C/i,
    title: "The engine's PyTorch install is broken.",
    fix: "Re-run the engine installer to repair it. If you changed Python packages by hand, undo that first.",
  },
  {
    id: "missing-file",
    severity: "degraded",
    test: /Value not in list|not in list|No such file or directory[^\n]*models/i,
    title:
      "ComfyUI does not have a model, LoRA or other file this workflow names.",
    fix: "Download the missing file into the ComfyUI models folder (the admin engine page lists each file and where it goes), then retry.",
  },
  {
    id: "missing-node",
    severity: "degraded",
    test: /does not exist|node .* not found|Cannot execute because a node is missing/i,
    title: "ComfyUI is missing a node this workflow needs.",
    fix: "Install the custom node pack the workflow uses (or update ComfyUI), restart the engine, then retry.",
  },
  {
    id: "interrupted",
    severity: "degraded",
    test: /interrupt/i,
    title: "The run was interrupted in ComfyUI.",
    fix: "Retry to run it again.",
  },
]

/** The known problem behind a failure message, or null. */
export function diagnose(message: string): EngineProblem | null {
  const rule = RULES.find((candidate) => candidate.test.test(message))
  if (!rule) return null
  return {
    id: rule.id,
    severity: rule.severity,
    title: rule.title,
    fix: rule.fix,
  }
}

/** A failure message rewritten for people: title and fix, then the raw detail. */
export function explainEngineFailure(message: string): string {
  const problem = diagnose(message)
  if (!problem) return message
  if (problem.id === "interrupted") return `${problem.title} ${problem.fix}`
  return `${problem.title} ${problem.fix} (${message.slice(0, 300)})`
}

/**
 * Out-of-memory advice for this job (decision 13.86, after SimpliGen's
 * job-aware OOM hints): names the size it asked for and a concrete smaller
 * one. Wan's frame grid is 4n+1 and sizes snap to 16 px.
 */
export function memoryAdvice(job: {
  width: number
  height: number
  frames?: number
  vramGb?: number | null
}): string {
  const snap = (n: number) => Math.max(256, Math.round(n / 16) * 16)
  const asked = `${job.width}×${job.height}${job.frames && job.frames > 1 ? `, ${job.frames} frames` : ""}`
  const tips: string[] = []
  const pixels = job.width * job.height
  if (pixels > 480 * 832) {
    const scale = Math.sqrt((480 * 832) / pixels)
    tips.push(`${snap(job.width * scale)}×${snap(job.height * scale)}`)
  }
  if (job.frames && job.frames > 49)
    tips.push(`${Math.max(49, Math.floor((job.frames * 2) / 3 / 4) * 4 + 1)} frames`)
  const card = job.vramGb ? ` on a card with ${job.vramGb} GB` : ""
  return tips.length
    ? `This job asked for ${asked}${card}; try ${tips.join(" and ")}.`
    : `This job (${asked}) is already small${card}; close other GPU apps or start ComfyUI with --lowvram.`
}

/**
 * Custom node packs that failed to load, from ComfyUI's startup output
 * (lines like "0.0 seconds (IMPORT FAILED): C:\...\custom_nodes\Pack").
 */
export function failedCustomNodes(startupLog: string): string[] {
  const names = new Set<string>()
  for (const match of startupLog.matchAll(
    /\(IMPORT FAILED\):\s*(\S[^\r\n]*)/g
  )) {
    const name = match[1]!.trim().split(/[\\/]/).pop()
    if (name) names.add(name)
  }
  return [...names]
}
