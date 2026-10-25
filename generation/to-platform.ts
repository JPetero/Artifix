import { getModel } from "./catalog"
import { mapPlane } from "./catalog/mappers"
import type {
  GenerationPlane,
  ModelEntry,
  PlatformRequest,
  SettingValue,
  Workflow,
} from "./catalog/types"

export type ResolvedPlane = {
  model: ModelEntry
  workflow: Workflow
  /** The settings the request was built from: store these with the generation. */
  settings: Record<string, SettingValue>
  request: PlatformRequest
}

/**
 * Validates a plane against one entry and builds its request. The path always
 * comes from the catalog; a plane that carries its own path is refused.
 */
export function resolvePlaneFor(
  model: ModelEntry,
  plane: GenerationPlane
): ResolvedPlane {
  if ("path" in plane || "endpoint" in plane)
    throw new Error("Model paths come from the catalog, never the request.")
  const { workflow, settings, request } = mapPlane(model, plane)
  return { model, workflow, settings, request }
}

/** Unknown and hidden model ids are rejected (getModel throws). */
export function resolvePlane(plane: GenerationPlane): ResolvedPlane {
  return resolvePlaneFor(getModel(plane.model), plane)
}

export function toPlatformFor(
  model: ModelEntry,
  plane: GenerationPlane
): PlatformRequest {
  return resolvePlaneFor(model, plane).request
}

export function toPlatform(plane: GenerationPlane): PlatformRequest {
  return resolvePlane(plane).request
}
