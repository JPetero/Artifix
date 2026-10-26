import { randomUUID } from "node:crypto"

import { createJsonFile } from "./jobs"
import { isCameraMove, type CameraMove } from "./motion"
import { isWorkflowId, type WorkflowId } from "./workflows"

/**
 * Scene presets (decision 13.63): a reusable prompt, negative prompt,
 * subject motion, camera move and generation settings, loaded into the
 * Generate form and saved from it. `<dataDir>/scene-presets.json`, local
 * disk only. Characters (characters.ts) stay the model + LoRA + face part.
 */

export const PRESET_SETTINGS = [
  "width",
  "height",
  "frames",
  "fps",
  "steps",
  "cfg",
] as const

export type ScenePreset = {
  id: string
  name: string
  workflow?: WorkflowId
  prompt: string
  negative: string
  motion: string
  camera: CameraMove
  settings: Partial<Record<(typeof PRESET_SETTINGS)[number], number>>
  createdAt: string
}

export type ScenePresetInput = Omit<ScenePreset, "id" | "createdAt">

/** Validates a preset from form text; answers an error or the preset. */
export function parseScenePreset(
  get: (key: string) => string
): ScenePresetInput | { error: string } {
  const name = get("presetName").slice(0, 60)
  if (!name) return { error: "Name the preset." }
  const workflow = get("workflow")
  const camera = get("camera") || "none"
  const settings: ScenePreset["settings"] = {}
  for (const key of PRESET_SETTINGS) {
    const raw = get(key)
    if (raw === "") continue
    const n = Number(raw)
    if (!Number.isFinite(n)) return { error: `Invalid ${key}.` }
    settings[key] = n
  }
  return {
    name,
    workflow: isWorkflowId(workflow) ? workflow : undefined,
    prompt: get("prompt").slice(0, 4000),
    negative: get("negative").slice(0, 2000),
    motion: get("motion").slice(0, 1000),
    camera: isCameraMove(camera) ? camera : "none",
    settings,
  }
}

export function createPresetStore(dataDir: string) {
  const { readAll, mutate } = createJsonFile<ScenePreset>(
    dataDir,
    "scene-presets.json"
  )
  return {
    list: readAll,
    add: (input: ScenePresetInput) =>
      mutate((all) => {
        const preset: ScenePreset = {
          ...input,
          id: randomUUID(),
          createdAt: new Date().toISOString(),
        }
        all.push(preset)
        return preset
      }),
    remove: (id: string) =>
      mutate((all) => {
        const index = all.findIndex((p) => p.id === id)
        if (index >= 0) all.splice(index, 1)
        return index >= 0
      }),
  }
}

export type PresetStore = ReturnType<typeof createPresetStore>
