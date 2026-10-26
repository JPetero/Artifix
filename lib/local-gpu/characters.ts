import { randomInt, randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { detectFromName, type Architecture } from "./lora-compat"
import type { Attestation } from "./submission"
import {
  WORKFLOWS,
  workflowArchitecture,
  type ModelSource,
  type WorkflowId,
  type WorkflowParams,
} from "./workflows"

/**
 * Character presets (decision 13.41): a named, reusable character, made of a
 * model + LoRAs with weights + an optional face reference (with its
 * attestation) + base prompts + a seed policy + sampler defaults. Stored in
 * `<dataDir>/characters.json` on local disk only.
 */

export type SeedPolicy =
  | { mode: "fixed"; seed: number }
  /** One of `count` locked seeds: seed, seed+1, … seed+count-1. */
  | { mode: "variations"; seed: number; count: number }

export type Character = {
  id: string
  name: string
  /** The model family the model and LoRAs belong to. */
  modelSource: ModelSource
  /** The exact architecture (decision 13.63); older presets lack it. */
  architecture?: Architecture
  model?: string
  loras: { name: string; strength: number }[]
  /** Face reference: the ComfyUI input name, plus its attestation. */
  face?: { comfyImage: string; attestation: Attestation }
  prompt: string
  negative: string
  seed: SeedPolicy
  sampler?: string
  scheduler?: string
  steps?: number
  cfg?: number
  /** Preselected in every form (decision 13.64): one character at most. */
  isDefault?: boolean
  createdAt: string
}

/** "name.safetensors:0.8" per line (strength optional). */
export function parseLoraLines(text: string): Character["loras"] {
  return text
    .split(/\r?\n|,/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4)
    .map((line) => {
      const match = /^(.+?)(?::\s*(-?\d+(?:\.\d+)?))?$/.exec(line)!
      return { name: match[1]!.trim(), strength: Number(match[2] ?? 0.8) }
    })
}

export function seedFor(
  policy: SeedPolicy,
  pick: (n: number) => number = (n) => randomInt(0, n)
): number {
  return policy.mode === "fixed"
    ? policy.seed
    : policy.seed + pick(Math.max(1, policy.count))
}

/** A character's architecture: declared, else from its loader and model. */
export function characterArchitecture(character: Character): Architecture {
  if (character.architecture) return character.architecture
  if (character.modelSource === "checkpoints") return "sdxl"
  if (character.modelSource === "gguf") return "flux"
  return detectFromName(character.model ?? "")?.architecture ?? "unknown"
}

/**
 * Merges a character into a submission. The model and LoRAs apply only to
 * workflows of the same architecture (an SDXL LoRA cannot load into Wan, a
 * Wan 1.3B LoRA not into Wan 14B; decision 13.63); an unknown one falls
 * back to the loader family and the per-LoRA check at submit;
 * prompts, seed policy and sampler settings apply everywhere, long-form
 * clips included. The face reference fills the image of workflows that take
 * a face/reference image when the form has none.
 */
export function applyCharacter(
  character: Character,
  workflow: WorkflowId,
  input: Partial<WorkflowParams>,
  pick?: (n: number) => number
): { params: Partial<WorkflowParams>; faceUsed: boolean } {
  const spec = WORKFLOWS[workflow]
  const own = characterArchitecture(character)
  const target = workflowArchitecture(
    workflow,
    character.model ?? input.model ?? spec.defaults.model
  )
  const sameFamily =
    spec.modelSource === character.modelSource &&
    (own === "unknown" || own === target)
  const join = (a: string | undefined, b: string | undefined) =>
    [a, b]
      .map((v) => v?.trim())
      .filter(Boolean)
      .join(", ")
  const params: Partial<WorkflowParams> = {
    ...input,
    prompt: join(character.prompt, input.prompt),
    negative: join(character.negative, input.negative),
    seed: seedFor(character.seed, pick),
    sampler: character.sampler ?? input.sampler,
    scheduler: character.scheduler ?? input.scheduler,
    steps: character.steps ?? input.steps,
    cfg: character.cfg ?? input.cfg,
  }
  if (sameFamily) {
    if (character.model) params.model = character.model
    params.loras = [...character.loras, ...(input.loras ?? [])].slice(0, 4)
  }
  const wantsFace =
    workflow === "sdxl-faceid" || workflow === "sdxl-i2i"
      ? !input.image && Boolean(character.face)
      : false
  if (wantsFace) params.image = character.face!.comfyImage
  return { params, faceUsed: wantsFace }
}

export function createCharacterStore(dataDir: string) {
  const file = join(dataDir, "characters.json")
  let chain: Promise<unknown> = Promise.resolve()
  async function readAll(): Promise<Character[]> {
    try {
      return JSON.parse(await readFile(file, "utf8")) as Character[]
    } catch {
      return []
    }
  }
  function mutate<T>(fn: (all: Character[]) => T): Promise<T> {
    const next = chain.then(async () => {
      const all = await readAll()
      const result = fn(all)
      await mkdir(dataDir, { recursive: true })
      await writeFile(`${file}.tmp`, JSON.stringify(all, null, 2))
      await rename(`${file}.tmp`, file)
      return result
    })
    chain = next.catch(() => {})
    return next
  }
  return {
    list: readAll,
    get: async (id: string) => (await readAll()).find((c) => c.id === id),
    add: (character: Omit<Character, "id" | "createdAt">) =>
      mutate((all) => {
        const full: Character = {
          ...character,
          id: randomUUID(),
          createdAt: new Date().toISOString(),
        }
        all.push(full)
        return full
      }),
    /** Makes `id` the default character (or none with null). */
    setDefault: (id: string | null) =>
      mutate((all) => {
        if (id && !all.some((c) => c.id === id)) return false
        for (const c of all) c.isDefault = c.id === id
        return true
      }),
    remove: (id: string) =>
      mutate((all) => {
        const index = all.findIndex((c) => c.id === id)
        if (index >= 0) all.splice(index, 1)
        return index >= 0
      }),
  }
}

export type CharacterStore = ReturnType<typeof createCharacterStore>
