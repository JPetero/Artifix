/**
 * Can this PC run the free engine? (decision 13.85, after SimpliGen's engine
 * requirements check.) Judged from ComfyUI's /system_stats in the browser:
 * the GPU name, its VRAM and the PC's RAM. Same quality on every PC that
 * passes (13.50); a weaker one is slower, so it gets a warning, not a block.
 * Pure and client-safe.
 */

export type GpuVerdict = {
  level: "ok" | "warn" | "block"
  /** One plain sentence per finding, most important first. */
  notes: string[]
}

/**
 * NVIDIA cards older than the RTX 20 / GTX 16 series (compute capability
 * below 7.5): the engine's PyTorch build and fp8 models do not support them.
 */
const TOO_OLD =
  /\b(GTX\s?(10\d\d|9\d\d|7\d\d|6\d\d)|GT\s?\d{3,4}|TITAN\s?(X|Xp|V)\b|Quadro\s?(P|M|K|GP|GV)\d|Tesla\s?(P|V|K|M)\d|Quadro\s?GV100)/i

/** A device name as ComfyUI reports it, e.g. "cuda:0 NVIDIA GeForce RTX 4060 : cudaMallocAsync". */
export function checkGpu(input: {
  device: string
  vramGb: number | null
  ramGb: number | null
}): GpuVerdict {
  const notes: string[] = []
  const name = input.device
  const nvidia = /nvidia|geforce|rtx|quadro|tesla|cuda/i.test(name)
  if (!nvidia || /^cpu\b/i.test(name))
    return {
      level: "block",
      notes: [
        "No NVIDIA graphics card was found. The free engine needs one (RTX 20 series or newer); use Artifix cloud instead.",
      ],
    }
  if (TOO_OLD.test(name))
    return {
      level: "block",
      notes: [
        "This graphics card is too old for the engine's models (it needs an RTX 20 / GTX 16 series or newer). Use Artifix cloud instead.",
      ],
    }
  const vram = input.vramGb
  if (vram !== null && vram < 4)
    return {
      level: "block",
      notes: [
        `This card has ${vram} GB of video memory; the engine needs at least 4 GB. Use Artifix cloud instead.`,
      ],
    }
  let level: GpuVerdict["level"] = "ok"
  if (vram !== null && vram < 8) {
    level = "warn"
    notes.push(
      `${vram} GB of video memory runs images well, but videos will be slow. Use the Fast setting.`
    )
  }
  if (input.ramGb !== null && input.ramGb < 31) {
    level = "warn"
    notes.push(
      `This PC has ${Math.round(input.ramGb)} GB of RAM. Close your browser's other tabs and other apps during videos; 32 GB makes big video models much faster.`
    )
  }
  if (/laptop|mobile|max-q/i.test(name))
    notes.push(
      "Laptop graphics cards slow down when hot or on battery: keep it plugged in and well ventilated."
    )
  return { level, notes }
}
