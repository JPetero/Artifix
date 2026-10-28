/**
 * LoRA ↔ model compatibility (decision 13.65). A LoRA only works on the
 * architecture it was trained for: ComfyUI silently skips keys that do not
 * match, so an SDXL or Wan 1.3B LoRA "loads" into Wan 14B and does nothing.
 * The loader type (checkpoints / unets / gguf) is not enough: Wan 1.3B, 5B
 * and 14B, Z-Image, Qwen-Image and MiniMax H3 all load through UNETLoader.
 *
 * Detection, strongest first: tensor shapes from the safetensors header
 * (the Artifix node route), the training metadata (kohya / musubi /
 * modelspec), the file name. Pure and client-safe.
 */

export type Architecture =
  | "sd15"
  | "sdxl"
  | "flux"
  | "wan21-1.3b"
  | "wan22-5b"
  | "wan-14b"
  | "z-image"
  | "krea2"
  | "qwen-image"
  | "minimax-h3"
  | "unknown"

export const ARCHITECTURE_LABELS: Record<Architecture, string> = {
  sd15: "SD 1.5",
  sdxl: "SDXL",
  flux: "Flux.1",
  "wan21-1.3b": "Wan 2.1 1.3B",
  "wan22-5b": "Wan 2.2 5B",
  "wan-14b": "Wan 14B (2.1 / 2.2)",
  "z-image": "Z-Image",
  krea2: "Krea 2",
  "qwen-image": "Qwen-Image",
  "minimax-h3": "MiniMax H3",
  unknown: "Unknown",
}

export const ARCHITECTURES = Object.keys(ARCHITECTURE_LABELS) as Architecture[]

export function isArchitecture(value: unknown): value is Architecture {
  return typeof value === "string" && value in ARCHITECTURE_LABELS
}

/** shapes: from the header; metadata: training notes; name: file name. */
export type Confidence = "shapes" | "metadata" | "name" | "none"

export type LoraDetection = {
  architecture: Architecture
  confidence: Confidence
  evidence: string
  /** Wan 2.1 I2V 14B LoRAs carry image cross-attention (k_img / v_img). */
  imageAttention?: boolean
}

/** What a workflow's model is, from the workflow family and the file name. */
export function modelArchitecture(
  family:
    "sdxl" | "flux" | "wan" | "z-image" | "qwen-image" | "minimax-h3" | "krea2",
  defaultArchitecture: Architecture,
  modelFile: string | undefined
): Architecture {
  if (family !== "wan") return defaultArchitecture
  return wanSizeFromName(modelFile ?? "") ?? defaultArchitecture
}

function wanSizeFromName(name: string): Architecture | null {
  const n = name.toLowerCase()
  if (/(?:^|[^\d.])1[._]3b/.test(n)) return "wan21-1.3b"
  if (/(?:^|[^\d])14b/.test(n)) return "wan-14b"
  if (/(?:^|[^\d.])5b/.test(n)) return "wan22-5b"
  return null
}

const WAN_DIMS: Record<number, Architecture> = {
  1536: "wan21-1.3b",
  3072: "wan22-5b",
  5120: "wan-14b",
}

const SD_CONTEXT: Record<number, Architecture> = { 768: "sd15", 2048: "sdxl" }

/** The input width of a LoRA down/A matrix ([rank, in_features]). */
function inFeatures(shape: number[] | undefined): number | undefined {
  return Array.isArray(shape) && shape.length >= 2 ? shape[1] : undefined
}

const DOWN = /(?:lora_down|lora_A|lora\.down)\.weight$/

/** Classifies from the safetensors header: { key: shape }. */
export function detectFromShapes(
  tensors: Record<string, number[]>
): LoraDetection | null {
  const keys = Object.keys(tensors)
  if (!keys.length) return null
  const has = (re: RegExp) => keys.some((k) => re.test(k))
  const down = (re: RegExp) =>
    keys.filter((k) => re.test(k) && DOWN.test(k)).map((k) => tensors[k])

  if (has(/double_blocks|single_blocks|single_transformer_blocks/))
    return {
      architecture: "flux",
      confidence: "shapes",
      evidence: "Flux double/single blocks",
    }

  const wanBlock = /blocks[._]\d+[._](?:self_attn|cross_attn|ffn)/
  if (has(wanBlock)) {
    const dim = down(/blocks[._]\d+[._]self_attn[._]q\b/)
      .map(inFeatures)
      .find((d) => d !== undefined)
    const architecture = dim ? WAN_DIMS[dim] : undefined
    const imageAttention = has(/cross_attn[._](?:k|v)_img/)
    if (architecture)
      return {
        architecture,
        confidence: "shapes",
        evidence: `Wan blocks, hidden size ${dim}`,
        imageAttention,
      }
    return {
      architecture: "unknown",
      confidence: "shapes",
      evidence: dim
        ? `Wan blocks with an unknown hidden size ${dim}`
        : "Wan blocks without a readable hidden size",
      imageAttention,
    }
  }

  if (has(/img_mlp|txt_mlp|img_mod/))
    return {
      architecture: "qwen-image",
      confidence: "shapes",
      evidence: "Qwen-Image dual-stream blocks",
    }

  if (has(/lora_te2_|text_encoder_2/))
    return {
      architecture: "sdxl",
      confidence: "shapes",
      evidence: "two text encoders (SDXL)",
    }
  if (has(/lora_unet_|input_blocks|down_blocks/)) {
    const context = down(/attn2[._]to_k/)
      .map(inFeatures)
      .find((d) => d !== undefined)
    const architecture = context ? SD_CONTEXT[context] : undefined
    if (architecture)
      return {
        architecture,
        confidence: "shapes",
        evidence: `UNet cross-attention width ${context}`,
      }
  }
  return null
}

const METADATA_KEYS = [
  "modelspec.architecture",
  "ss_base_model_version",
  "ss_architecture",
  "ss_sd_model_name",
  "base_model",
]

/** Classifies from training metadata (kohya-ss, musubi-tuner, modelspec). */
export function detectFromMetadata(
  metadata: Record<string, string> | undefined
): LoraDetection | null {
  if (!metadata) return null
  const text = METADATA_KEYS.map((k) => metadata[k])
    .filter((v): v is string => typeof v === "string")
    .join(" ")
    .toLowerCase()
  if (!text) return null
  const evidence = `training metadata: ${text.slice(0, 80)}`
  const hit = (architecture: Architecture) => ({
    architecture,
    confidence: "metadata" as const,
    evidence,
  })
  if (/wan/.test(text)) {
    const size = wanSizeFromName(text)
    return size
      ? hit(size)
      : { ...hit("unknown"), evidence: `${evidence} (Wan, size unknown)` }
  }
  if (/z[-_ ]?image/.test(text)) return hit("z-image")
  if (/krea/.test(text)) return hit("krea2")
  if (/qwen[-_ ]?image/.test(text)) return hit("qwen-image")
  if (/flux/.test(text)) return hit("flux")
  if (/sdxl|stable-diffusion-xl|sd_xl/.test(text)) return hit("sdxl")
  if (/sd_v1|sd1|stable-diffusion-v1/.test(text)) return hit("sd15")
  return null
}

/** The weakest signal: a guess from the file name, never enough to block. */
export function detectFromName(name: string): LoraDetection | null {
  const n = name.toLowerCase()
  const guess = (architecture: Architecture) => ({
    architecture,
    confidence: "name" as const,
    evidence: `file name "${name}"`,
  })
  if (/wan/.test(n)) {
    const size = wanSizeFromName(n)
    return size ? guess(size) : null
  }
  if (/z[-_]?image/.test(n)) return guess("z-image")
  if (/krea/.test(n)) return guess("krea2")
  if (/qwen/.test(n)) return guess("qwen-image")
  if (/flux/.test(n)) return guess("flux")
  if (/sdxl|_xl[_.]|pony|illustrious/.test(n)) return guess("sdxl")
  return null
}

export function detectLora(input: {
  name: string
  tensors?: Record<string, number[]>
  metadata?: Record<string, string>
}): LoraDetection {
  const shapes = input.tensors ? detectFromShapes(input.tensors) : null
  if (shapes && shapes.architecture !== "unknown") return shapes
  return (
    detectFromMetadata(input.metadata) ??
    shapes ??
    detectFromName(input.name) ?? {
      architecture: "unknown",
      confidence: "none",
      evidence: "no header shapes, metadata or name hint",
    }
  )
}

/** What a check uses: the operator's override, else the detection. */
export function effectiveDetection(
  entry: { override?: Architecture; detected?: LoraDetection } | undefined,
  name: string
): Pick<LoraDetection, "architecture" | "confidence" | "imageAttention"> {
  if (entry?.override)
    return {
      architecture: entry.override,
      confidence: "shapes",
      imageAttention: entry.detected?.imageAttention,
    }
  return (
    entry?.detected ??
    detectFromName(name) ?? { architecture: "unknown", confidence: "none" }
  )
}

export type Compatibility =
  | { status: "compatible"; note?: string }
  | { status: "unknown"; message: string }
  | { status: "incompatible"; message: string }

/**
 * Whether a LoRA of `lora` architecture can apply to a `model`. An operator
 * override counts as shapes-level certainty. A name-only guess never blocks.
 */
export function checkCompatibility(
  loraName: string,
  lora: {
    architecture: Architecture
    confidence: Confidence
    imageAttention?: boolean
  },
  model: Architecture,
  modelIsWan22 = false
): Compatibility {
  const target = ARCHITECTURE_LABELS[model]
  if (lora.architecture === "unknown" || model === "unknown")
    return {
      status: "unknown",
      message: `${loraName}: architecture could not be verified for ${target}. It may load without effect; inspect it in the LoRA library or set its architecture.`,
    }
  if (lora.architecture === model) {
    if (model === "wan-14b" && modelIsWan22 && lora.imageAttention)
      return {
        status: "compatible",
        note: `${loraName}: a Wan 2.1 I2V 14B LoRA; its image cross-attention weights have no place in Wan 2.2 and are skipped.`,
      }
    return { status: "compatible" }
  }
  const message = `${loraName} is a ${ARCHITECTURE_LABELS[lora.architecture]} LoRA and cannot apply to ${target}. Pick a ${target} LoRA, or a workflow for ${ARCHITECTURE_LABELS[lora.architecture]}.`
  if (lora.confidence === "name")
    return {
      status: "unknown",
      message: `${message} (Guessed from the file name only: inspect it to confirm.)`,
    }
  return { status: "incompatible", message }
}
