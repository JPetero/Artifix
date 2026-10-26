import type { ComfyClient } from "./comfy-client"
import { createJsonFile } from "./jobs"
import {
  checkCompatibility,
  detectLora,
  effectiveDetection,
  type Architecture,
  type LoraDetection,
} from "./lora-compat"
import { checkPromptForMinors } from "./prompt-filter"
import { isWan22, workflowArchitecture, type WorkflowId } from "./workflows"

/**
 * The LoRA library (decision 13.65). The LoRA files in ComfyUI/models/loras
 * stay the source of truth and are never written: this sidecar
 * (`<dataDir>/lora-library.json`) only records what Artifix detected about
 * each file and what the operator added (an architecture override, trigger
 * words, a default strength, notes).
 */

export type LoraEntry = {
  name: string
  detected?: LoraDetection & {
    source: "artifix" | "metadata" | "name"
    size?: number
    mtime?: number
    inspectedAt: string
  }
  /** Operator-declared architecture; wins over detection. */
  override?: Architecture
  triggerWords?: string
  defaultStrength?: number
  notes?: string
}

export function createLoraLibrary(dataDir: string) {
  const { readAll, mutate } = createJsonFile<LoraEntry>(
    dataDir,
    "lora-library.json"
  )

  function upsert(name: string, fn: (entry: LoraEntry) => void) {
    return mutate((all) => {
      let entry = all.find((e) => e.name === name)
      if (!entry) {
        entry = { name }
        all.push(entry)
      }
      fn(entry)
      return structuredClone(entry)
    })
  }

  /** Reads the header through ComfyUI (read-only) and records the result. */
  async function inspect(client: ComfyClient, name: string) {
    const info = await client.loraInfo(name)
    const detection = detectLora({
      name,
      tensors: info?.tensors,
      metadata: info?.metadata,
    })
    return upsert(name, (entry) => {
      entry.detected = {
        ...detection,
        source: detection.confidence === "name" || !info ? "name" : info.source,
        size: info?.size,
        mtime: info?.mtime,
        inspectedAt: new Date().toISOString(),
      }
    })
  }

  return {
    list: readAll,
    get: async (name: string) => (await readAll()).find((e) => e.name === name),
    upsert,
    inspect,
  }
}

export type LoraLibrary = ReturnType<typeof createLoraLibrary>

export type LoraCheck = { errors: string[]; warnings: string[] }

/**
 * Checks every LoRA of a submission against the workflow's model: names
 * through the minor filter, then architecture. LoRAs not inspected yet are
 * inspected first (header only); an unreachable inspection leaves a warning.
 */
export async function checkLoras(input: {
  library: LoraLibrary
  client: ComfyClient
  workflow: WorkflowId
  model: string | undefined
  loras: { name: string }[]
}): Promise<LoraCheck> {
  const result: LoraCheck = { errors: [], warnings: [] }
  const target = workflowArchitecture(input.workflow, input.model)
  for (const { name } of input.loras) {
    const words = name.replace(/\.[a-z0-9]+$/i, "").replace(/[_.\-]+/g, " ")
    const minors = checkPromptForMinors(words)
    if (!minors.ok) {
      result.errors.push(`${name}: ${minors.reason}`)
      continue
    }
    let entry = await input.library.get(name)
    if (!entry?.override && !entry?.detected)
      entry = await input.library
        .inspect(input.client, name)
        .catch((error: Error) => {
          result.warnings.push(`${name}: could not inspect (${error.message}).`)
          return entry
        })
    const check = checkCompatibility(
      name,
      effectiveDetection(entry, name),
      target,
      isWan22(input.workflow)
    )
    if (check.status === "incompatible") result.errors.push(check.message)
    else if (check.status === "unknown") result.warnings.push(check.message)
    else if (check.note) result.warnings.push(check.note)
  }
  return result
}
