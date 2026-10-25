import { mapPlane } from "./mappers"
import { MEDIA_ROLES } from "./media-inputs"
import type { CatalogEntry, GeneratorTab, MediaRole, Workflow } from "./types"

/** What a family file writes; `defineModel` derives the rest. */
export type ModelSpec = Omit<
  CatalogEntry,
  "roles" | "requiredRoles" | "requirePrompt" | "mediaModes" | "toPlatform"
> & {
  /** Panel sub-tabs; their roles come from the workflows that name them. */
  mediaModes?: readonly { id: string; label: string; tab?: GeneratorTab }[]
}

function maxRoles(
  workflows: readonly Workflow[]
): Partial<Record<MediaRole, number>> {
  const roles: Partial<Record<MediaRole, number>> = {}
  for (const role of MEDIA_ROLES) {
    const max = Math.max(
      0,
      ...workflows.map((workflow) => {
        const spec = workflow.media[role]
        return spec ? (spec.single ? 1 : spec.max) : 0
      })
    )
    if (max) roles[role] = max
  }
  return roles
}

/**
 * Builds a contract entry (generation/catalog/types.ts). The template-facing
 * fields (`roles`, mode roles, `requiredRoles`, `requirePrompt`, `toPlatform`)
 * are derived from the workflows, so nothing is declared twice.
 */
export function defineModel(spec: ModelSpec): CatalogEntry {
  const { mediaModes: modeSpecs, ...rest } = spec
  const mediaModes = modeSpecs?.map((mode) => {
    const workflows = spec.workflows.filter((w) => w.mode === mode.id)
    return {
      ...mode,
      roles: maxRoles(workflows),
      ...(workflows.length &&
      workflows.every((workflow) => workflow.requireAnyOf?.length)
        ? { requireAny: true }
        : {}),
    }
  })
  const requiredRoles = MEDIA_ROLES.filter((role) =>
    spec.workflows.every((workflow) => workflow.requiredRoles?.includes(role))
  )
  const entry: CatalogEntry = {
    ...rest,
    roles: maxRoles(spec.workflows),
    ...(mediaModes ? { mediaModes } : {}),
    ...(requiredRoles.length ? { requiredRoles } : {}),
    requirePrompt: spec.workflows.every((workflow) =>
      Boolean(workflow.prompt?.required)
    ),
    toPlatform: (plane) => mapPlane(entry, plane).request,
  }
  return entry
}
