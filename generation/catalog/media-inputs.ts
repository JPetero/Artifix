import type {
  CatalogEntry,
  GenerationPlane,
  GeneratorTab,
  MediaItem,
  MediaKind,
  MediaMode,
  MediaRole,
  ModelEntry,
  Workflow,
} from "./types"

export const MEDIA_ROLES: MediaRole[] = [
  "source",
  "start",
  "end",
  "reference",
  "video",
  "audio",
]
export const ROLE_LABEL: Record<MediaRole, string> = {
  source: "Source video",
  start: "Start frame",
  end: "End frame",
  reference: "Image references",
  video: "Video references",
  audio: "Audio references",
}
export const ROLE_KIND: Record<MediaRole, MediaKind> = {
  source: "video",
  start: "image",
  end: "image",
  reference: "image",
  video: "video",
  audio: "audio",
}

export function inputRoles(
  model: ModelEntry,
  mode?: string
): ModelEntry["roles"] {
  if (!mode) return model.roles
  const selected = model.mediaModes?.find((item) => item.id === mode)
  if (!selected) throw new Error(`Unknown input mode for ${model.label}.`)
  return selected.roles
}

export function groupMedia(items: MediaItem[]): GenerationPlane["media"] {
  const grouped: GenerationPlane["media"] = {}
  for (const item of items) (grouped[item.role] ??= []).push(item)
  return grouped
}

export function mergeMedia(
  current: MediaItem[],
  role: MediaRole,
  selected: MediaItem[],
  max: number
): MediaItem[] {
  if (
    selected.some(
      (item) =>
        item.role !== role || (item.kind && item.kind !== ROLE_KIND[role])
    )
  )
    throw new Error(
      `Choose ${ROLE_KIND[role]} files for ${ROLE_LABEL[role].toLowerCase()}.`
    )
  const existing =
    max === 1 ? current.filter((item) => item.role !== role) : current
  const next = [...existing]
  for (const item of selected) {
    if (!next.some((other) => other.role === role && other.url === item.url))
      next.push(item)
  }
  if (!max || next.filter((item) => item.role === role).length > max)
    throw new Error(`${ROLE_LABEL[role]}: maximum ${max} attachments.`)
  return next
}

export const REFERENCE_ROLE = {
  image: "reference",
  video: "video",
  audio: "audio",
} as const

export function mergeReferences(
  current: MediaItem[],
  selected: (Omit<MediaItem, "role" | "kind"> & { kind: MediaKind })[],
  roles: ModelEntry["roles"]
): MediaItem[] {
  const next = [...current]
  for (const item of selected) {
    if (next.some((other) => other.url === item.url)) continue
    const role = REFERENCE_ROLE[item.kind]
    const max = roles[role] ?? 0
    if (!max)
      throw new Error(
        `${item.kind} references are not supported by this model.`
      )
    if (next.filter((other) => other.role === role).length >= max)
      throw new Error(`${ROLE_LABEL[role]}: maximum ${max} attachments.`)
    next.push({ ...item, role })
  }
  return next
}

export function inferInputMode(
  model: ModelEntry,
  media: MediaItem[]
): string | undefined {
  if (!media.length || !model.mediaModes) return undefined
  const firstRole =
    media.find((item) => item.role === "start" || item.role === "end")?.role ??
    media[0]!.role
  return model.mediaModes.find((mode) => (mode.roles[firstRole] ?? 0) > 0)?.id
}

export function changeImageRole(
  model: ModelEntry,
  media: MediaItem[],
  id: string,
  role: "reference" | "start" | "end"
): MediaItem[] {
  if (!model.roles[role])
    throw new Error(`${ROLE_LABEL[role]} is not supported by this model.`)
  const target = media.find((item) => item.id === id)
  if (!target || ROLE_KIND[target.role] !== "image")
    throw new Error("Only images can be assigned a frame role.")
  const next = media.map((item): MediaItem => {
    if (item.id === id) return { ...item, role }
    if (role !== "reference" && item.role === role)
      return { ...item, role: "reference" }
    return item
  })
  for (const key of ["reference", "start", "end"] as const) {
    if (
      next.filter((item) => item.role === key).length > (model.roles[key] ?? 0)
    )
      throw new Error(
        `${ROLE_LABEL[key]}: maximum ${model.roles[key] ?? 0} attachments.`
      )
  }
  return next
}

export function validateMedia(
  model: ModelEntry,
  media: GenerationPlane["media"],
  mode?: string
): void {
  const roles = inputRoles(model, mode)
  for (const [key, items] of Object.entries(media)) {
    const role = key as MediaRole
    const max = roles[role] ?? 0
    if (!Array.isArray(items)) throw new Error("Invalid media inputs.")
    if (!items.length) continue
    if (!MEDIA_ROLES.includes(role) || !max) {
      if (
        mode === "frames" &&
        (role === "reference" || role === "video" || role === "audio")
      )
        throw new Error(
          "References are not supported with start/end frames. Change the frame to Reference image, or remove the other references."
        )
      throw new Error(
        `${ROLE_LABEL[role] ?? key} are not supported by this model or input mode.`
      )
    }
    if (items.length > max)
      throw new Error(
        `${ROLE_LABEL[role]}: maximum ${max} for ${model.label}. Remove extra attachments.`
      )
    for (const item of items) {
      if (
        !item ||
        item.role !== role ||
        typeof item.url !== "string" ||
        !/^https?:\/\//.test(item.url)
      )
        throw new Error(`Invalid ${ROLE_LABEL[role].toLowerCase()} URL.`)
      if (item.kind && item.kind !== ROLE_KIND[role])
        throw new Error(
          `${ROLE_LABEL[role]} only accepts ${ROLE_KIND[role]} files.`
        )
    }
  }
  for (const role of model.requiredRoles ?? []) {
    if (!media[role]?.length)
      throw new Error(
        `Add a ${ROLE_LABEL[role].toLowerCase()} to use ${model.label}.`
      )
  }
  if (
    model.mediaModes?.find((item) => item.id === mode)?.requireAny &&
    !Object.values(media).some((items) => items?.length)
  ) {
    throw new Error("Add at least one image, video, or audio reference.")
  }
}

const PLURAL_ROLE: Partial<Record<MediaRole, boolean>> = {
  reference: true,
  video: true,
  audio: true,
}

/** One attachment of a role, with its article: "a start frame", "an image reference". */
export const ROLE_ONE: Record<MediaRole, string> = {
  source: "a source video",
  start: "a start frame",
  end: "an end frame",
  reference: "an image reference",
  video: "a video reference",
  audio: "an audio reference",
}

/** "Start frame is not" / "Image references are not" supported. */
export function unsupportedRole(role: MediaRole): string {
  return `${ROLE_LABEL[role]} ${PLURAL_ROLE[role] ? "are" : "is"} not supported by this model or input mode.`
}

/** Roles with at least one attachment, in MEDIA_ROLES order. */
export function presentRoles(media: GenerationPlane["media"]): MediaRole[] {
  for (const key of Object.keys(media))
    if (!MEDIA_ROLES.includes(key as MediaRole))
      throw new Error("Invalid media inputs.")
  return MEDIA_ROLES.filter((role) => (media[role]?.length ?? 0) > 0)
}

function extension(url: string): string | undefined {
  try {
    const name = new URL(url).pathname.split("/").pop() ?? ""
    const dot = name.lastIndexOf(".")
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : undefined
  } catch {
    return undefined
  }
}

/**
 * Checks attachments against the workflow that will receive them: every role
 * is declared, each role holds at most its documented count of the right kind,
 * URLs are http(s), required roles are present, and the total stays within
 * `maxTotal` (model-catalog §4.1 rules 8, 11). Used by the UI and the server.
 */
export function validateWorkflowMedia(
  entry: CatalogEntry,
  workflow: Workflow,
  media: GenerationPlane["media"]
): void {
  let total = 0
  for (const role of presentRoles(media)) {
    const items = media[role]
    if (!Array.isArray(items)) throw new Error("Invalid media inputs.")
    const spec = workflow.media[role]
    if (!spec) throw new Error(unsupportedRole(role))
    const max = spec.single ? 1 : spec.max
    if (items.length > max)
      throw new Error(
        `${ROLE_LABEL[role]}: maximum ${max} for ${entry.label}. Remove extra attachments.`
      )
    total += items.length
    for (const item of items) {
      if (
        !item ||
        item.role !== role ||
        typeof item.url !== "string" ||
        !/^https?:\/\//.test(item.url)
      )
        throw new Error(`Invalid ${ROLE_LABEL[role].toLowerCase()} URL.`)
      if (item.kind && item.kind !== ROLE_KIND[role])
        throw new Error(
          `${ROLE_LABEL[role]} only accepts ${ROLE_KIND[role]} files.`
        )
      const ext = spec.formats ? extension(item.url) : undefined
      if (ext && spec.formats && !spec.formats.includes(ext))
        throw new Error(
          `${ROLE_LABEL[role]}: ${ext.toUpperCase()} files are not supported. Use ${spec.formats.map((f) => f.toUpperCase()).join(", ")}.`
        )
    }
  }
  for (const role of workflow.requiredRoles ?? []) {
    if (!media[role]?.length)
      throw new Error(
        role === "start" && media.end?.length
          ? "Add a start frame before using an end frame."
          : `Add ${ROLE_ONE[role]} to use ${entry.label}.`
      )
  }
  if (
    workflow.requireAnyOf?.length &&
    !workflow.requireAnyOf.some((role) => media[role]?.length)
  ) {
    const kinds = [...new Set(workflow.requireAnyOf.map((r) => ROLE_KIND[r]))]
    const list =
      kinds.length > 2
        ? `${kinds.slice(0, -1).join(", ")}, or ${kinds[kinds.length - 1]}`
        : kinds.join(" or ")
    throw new Error(`Add at least one ${list} reference.`)
  }
  if (workflow.maxTotal !== undefined && total > workflow.maxTotal)
    throw new Error(
      `${entry.label} accepts at most ${workflow.maxTotal} attachments in total. Remove ${total - workflow.maxTotal}.`
    )
}

// --- Generator tabs and input modes (decisions 13.7) ---------------------

/**
 * The entry's input modes that belong to a generator tab. A mode without a
 * `tab` belongs to every tab of the entry; an entry without modes has none.
 */
export function tabModes(entry: ModelEntry, tab?: GeneratorTab): MediaMode[] {
  const modes = entry.mediaModes ?? []
  if (!tab) return [...modes]
  return modes.filter((mode) => (mode.tab ?? tab) === tab)
}

function roleKeys(mode: MediaMode): string {
  return Object.entries(mode.roles)
    .filter(([, max]) => (max ?? 0) > 0)
    .map(([role]) => role)
    .sort()
    .join(",")
}

/**
 * Modes of a tab that attachments cannot tell apart (two modes taking the
 * same roles, such as Genjutsu's Object swap and Restyle). The UI shows a
 * mode choice for these and only these; every other mode is inferred from
 * the attachments (layouts/AGENTS.md).
 */
export function explicitTabModes(
  entry: ModelEntry,
  tab?: GeneratorTab
): MediaMode[] {
  const modes = tabModes(entry, tab)
  const keys = modes.map(roleKeys)
  return keys.some((key, i) => keys.indexOf(key) !== i) ? modes : []
}

/**
 * The input mode a plane is sent with, from the active tab, an explicit mode
 * choice (only honoured for modes the attachments cannot tell apart) and the
 * attachments. Undefined when the entry has no modes, or when every mode is
 * in the tab and nothing is attached (routing then tries every workflow). An
 * entry whose tab holds only some of its modes always gets one of them, so
 * the Edit tab of Kling 4.0 never routes a bare prompt to text-to-video.
 */
export function resolveInputMode(
  entry: ModelEntry,
  media: MediaItem[],
  { tab, chosen }: { tab?: GeneratorTab; chosen?: string } = {}
): string | undefined {
  const modes = tabModes(entry, tab)
  if (!modes.length) return undefined
  const explicit = explicitTabModes(entry, tab)
  const picked = explicit.find((mode) => mode.id === chosen)
  if (picked) return picked.id
  if (media.length) {
    const firstRole =
      media.find((item) => item.role === "start" || item.role === "end")
        ?.role ?? media[0]!.role
    const inferred = modes.find((mode) => (mode.roles[firstRole] ?? 0) > 0)
    if (inferred) return inferred.id
  }
  if (modes.length === (entry.mediaModes?.length ?? 0) && !explicit.length)
    return undefined
  return modes[0]!.id
}

/**
 * What the Edit tab is missing, or null. Every Edit tab workflow edits an
 * attachment, but a dual-tab entry (Qwen Image 3, Grok Image 2.0, Ideogram
 * 4.0, Marketing Studio Image) also routes a bare prompt to its text
 * workflow. The UI therefore refuses an Edit tab Generate without media, so
 * a tab labelled "Edit" never runs a text-to-image or text-to-video request.
 */
export function missingTabInput(
  entry: ModelEntry,
  tab: GeneratorTab | undefined,
  media: readonly MediaItem[]
): string | null {
  if (tab !== "edit" || media.length > 0) return null
  return entry.surface === "image"
    ? "Add an image to edit."
    : "Add a video or image to edit."
}
