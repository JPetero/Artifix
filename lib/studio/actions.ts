"use server"

import { z } from "zod"

import { MODELS } from "@/generation/catalog"
import type { Surface } from "@/generation/catalog"
import {
  requireUploadContentType,
  requireUploadSize,
  mediaKindFromMime,
} from "@/generation/upload-contract"
import {
  getCurrentUserId,
  requireUserId,
  SIGN_IN_REQUIRED,
} from "@/lib/auth/current-user"
import {
  mediaUrlSchema,
  projectNameSchema,
  TERMINAL_STATUSES,
  uuidV4,
  type GenerationDocument,
  type ProjectDocument,
  type UploadDocument,
} from "@/lib/db/schemas"
import { purgeGeneration } from "@/lib/generations/purge"
import { getStorage } from "@/lib/storage"

import { UserError, type ActionResult } from "./action-result"
import { toRunRecord, type RunRecord, type RunSource } from "./history"
import type { Project } from "./projects"
import { isDuplicateKeyError, libraryCollections, runAction } from "./server-db"
import type { AssetLibraryItem } from "./uploads"

/**
 * The user's library: history, projects and uploads in MongoDB (decision
 * 5.3). Every action resolves the user itself and scopes each query by
 * `userId`, so another user's id behaves exactly like one that does not exist
 * (brief §5, §10). Signed out, reads return nothing without touching MongoDB
 * and writes ask the user to sign in.
 */

const DEFAULT_PAGE = 60
const MAX_PAGE = 100
const MAX_UPLOADS = 200
const RUN_SURFACES: readonly Surface[] = ["image", "video", "audio"]

const cursorSchema = z
  .string()
  .regex(/^\d{1,15}\.[0-9a-f-]{36}$/, "Invalid cursor")
  .transform((value) => {
    const [ms, id] = value.split(".")
    return { createdAt: new Date(Number(ms)), id: id! }
  })

const listGenerationsInput = z
  .object({
    cursor: cursorSchema.nullish(),
    limit: z.int().min(1).max(MAX_PAGE).optional(),
    /** One surface's runs only (a generator page); every surface when absent. */
    surface: z.enum(["image", "video", "audio"]).optional(),
  })
  .default({})

const projectInput = z.object({ id: uuidV4, name: projectNameSchema })

const recordUploadInput = z.object({
  publicUrl: mediaUrlSchema,
  kind: z.enum(["image", "video", "audio"]),
  contentType: z.string(),
  bytes: z.int().nonnegative(),
  name: z.string().trim().max(200).optional(),
})

export type GenerationPage = {
  records: RunRecord[]
  /** Pass back as `cursor` for the next, older page; null on the last page. */
  nextCursor: string | null
}

/** The user's generations, newest first, one page at a time. */
export async function listGenerations(
  data?: unknown
): Promise<ActionResult<GenerationPage>> {
  return runAction("library", () => readGenerations(data))
}

/**
 * Deletes one generation from the user's library: a soft delete (decision
 * 13.22) that hides it at once, then, best effort, its storage objects and
 * the platform's request data (`DELETE /requests/{id}`, decision 8.8); the
 * reconciler retries whatever fails (`purgePending`). Only finished runs can
 * go: a queued, in-progress or unclear (`pending_submit`) one is still
 * tracked at Higgsfield.
 */
export async function deleteGeneration(
  id: unknown
): Promise<ActionResult<null>> {
  return runAction("library", () => removeGeneration(id))
}

export async function listProjects(): Promise<ActionResult<Project[]>> {
  return runAction("projects", readProjects)
}

/** Creates a project under the client-chosen UUID, so the optimistic row keeps its id. Replays are idempotent. */
export async function createProject(
  data: unknown
): Promise<ActionResult<Project>> {
  return runAction("projects", () => insertProject(data))
}

export async function renameProject(
  data: unknown
): Promise<ActionResult<null>> {
  return runAction("projects", () => updateProjectName(data))
}

/** Deletes the project. Its generations stay in All Generations, untagged. */
export async function deleteProject(id: unknown): Promise<ActionResult<null>> {
  return runAction("projects", () => removeProject(id))
}

/** Marks the project as just used. */
export async function touchProject(id: unknown): Promise<ActionResult<null>> {
  return runAction("projects", () => markProjectUsed(id))
}

/** The Uploads tab of the asset library, newest first. */
export async function listUploads(): Promise<ActionResult<AssetLibraryItem[]>> {
  return runAction("uploads", readUploads)
}

/**
 * Records a reference after the browser's PUT succeeded. The URL must be one
 * `/api/upload` issued to this user (its pending row); a URL we never issued
 * answers "not found".
 */
export async function recordUpload(
  data: unknown
): Promise<ActionResult<AssetLibraryItem>> {
  return runAction("uploads", () => insertUpload(data))
}

// Action bodies. A UserError's message reaches the browser; any other error
// is logged and answered neutrally (runAction).

async function readGenerations(data: unknown): Promise<GenerationPage> {
  const {
    cursor,
    limit = DEFAULT_PAGE,
    surface,
  } = parse(listGenerationsInput, data)
  const userId = await getCurrentUserId()
  if (!userId) return { records: [], nextCursor: null }

  const { generations } = await libraryCollections()
  const docs = await generations
    .find({
      userId,
      deletedAt: { $exists: false },
      surface: surface ?? { $in: [...RUN_SURFACES] },
      ...(cursor
        ? {
            $or: [
              { createdAt: { $lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
            ],
          }
        : {}),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()

  const page = docs.slice(0, limit)
  const last = page.at(-1)
  return {
    records: page
      .filter(isRunSource)
      .map((doc) => toRunRecord(doc, label(doc))),
    nextCursor:
      docs.length > limit && last
        ? `${last.createdAt.getTime()}.${last._id}`
        : null,
  }
}

async function removeGeneration(id: unknown): Promise<null> {
  const generationId = parse(uuidV4, id)
  const userId = await requireUserId(SIGN_IN_REQUIRED.generate)
  const { generations } = await libraryCollections()
  const now = new Date()
  const result = await generations.updateOne(
    {
      _id: generationId,
      userId,
      deletedAt: { $exists: false },
      status: { $in: [...TERMINAL_STATUSES] },
    },
    {
      $set: { deletedAt: now, updatedAt: now, purgePending: true },
      // A deleted run leaves the copy queue: nothing is copied for it again.
      $unset: { copyPending: "", nextCopyAt: "", copyRetries: "" },
    }
  )
  if (result.matchedCount === 1) {
    await purgeGeneration(generationId).catch((caught: unknown) => {
      console.error("[library] purge after delete failed", {
        generationId,
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    })
    return null
  }
  const exists = await generations.countDocuments(
    { _id: generationId, userId, deletedAt: { $exists: false } },
    { limit: 1 }
  )
  // A tile that timed out in the browser can still be running here, and a
  // failed tile has no Cancel, so the refusal does not ask for one.
  throw new UserError(
    exists
      ? "This generation is still being processed. Try again once it finishes."
      : "Generation not found."
  )
}

async function readProjects(): Promise<Project[]> {
  const userId = await getCurrentUserId()
  if (!userId) return []
  const { projects } = await libraryCollections()
  const docs = await projects
    .find({ userId })
    .sort({ updatedAt: -1 })
    .limit(500)
    .toArray()
  return docs.map(toProject)
}

async function insertProject(data: unknown): Promise<Project> {
  const { id, name } = parse(projectInput, data)
  const userId = await requireUserId(SIGN_IN_REQUIRED.projects)
  const { projects } = await libraryCollections()
  const now = new Date()
  const doc: ProjectDocument = {
    _id: id,
    userId,
    name,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await projects.insertOne(doc)
    return toProject(doc)
  } catch (caught) {
    if (!isDuplicateKeyError(caught)) throw caught
    const existing = await projects.findOne({ _id: id, userId })
    if (existing) return toProject(existing)
    throw new UserError("Could not create the project. Try again.")
  }
}

async function updateProjectName(data: unknown): Promise<null> {
  const { id, name } = parse(projectInput, data)
  const userId = await requireUserId(SIGN_IN_REQUIRED.projects)
  const { projects } = await libraryCollections()
  const result = await projects.updateOne(
    { _id: id, userId },
    { $set: { name, updatedAt: new Date() } }
  )
  if (result.matchedCount === 0) throw new UserError("Project not found.")
  return null
}

async function removeProject(id: unknown): Promise<null> {
  const projectId = parse(uuidV4, id)
  const userId = await requireUserId(SIGN_IN_REQUIRED.projects)
  const { projects, generations } = await libraryCollections()
  const result = await projects.deleteOne({ _id: projectId, userId })
  if (result.deletedCount === 0) throw new UserError("Project not found.")
  await generations.updateMany(
    { userId, projectId },
    { $unset: { projectId: "" }, $set: { updatedAt: new Date() } }
  )
  return null
}

async function markProjectUsed(id: unknown): Promise<null> {
  const projectId = parse(uuidV4, id)
  const userId = await requireUserId(SIGN_IN_REQUIRED.projects)
  const { projects } = await libraryCollections()
  const result = await projects.updateOne(
    { _id: projectId, userId },
    { $set: { updatedAt: new Date() } }
  )
  if (result.matchedCount === 0) throw new UserError("Project not found.")
  return null
}

async function readUploads(): Promise<AssetLibraryItem[]> {
  const userId = await getCurrentUserId()
  if (!userId) return []
  const { uploads } = await libraryCollections()
  const docs = await uploads
    .find({ userId, status: "complete" })
    .sort({ createdAt: -1 })
    .limit(MAX_UPLOADS)
    .toArray()
  return docs.map(toLibraryItem)
}

async function insertUpload(data: unknown): Promise<AssetLibraryItem> {
  const input = parse(recordUploadInput, data)
  let contentType: string
  try {
    contentType = requireUploadContentType(input.contentType)
  } catch (caught) {
    throw new UserError(
      caught instanceof Error ? caught.message : "Unsupported file type."
    )
  }
  if (mediaKindFromMime(contentType) !== input.kind)
    throw new UserError("The file kind does not match its type.")
  try {
    requireUploadSize(input.kind, input.bytes)
  } catch (caught) {
    throw new UserError(
      caught instanceof Error ? caught.message : "The file is too large."
    )
  }
  const userId = await requireUserId(SIGN_IN_REQUIRED.upload)
  const { uploads } = await libraryCollections()
  const now = new Date()
  const notFound = "This upload was not found. Upload the file again."
  const ticket = await uploads.findOne({
    userId,
    publicUrl: input.publicUrl,
    contentType,
    bytes: input.bytes,
    status: "pending",
    expiresAt: { $gt: now },
  })
  // The PUT must have landed: an object of the signed size at the ticket's key.
  if (ticket?.key && !(await storedWithSize(ticket.key, input.bytes)))
    throw new UserError(notFound)
  const completed = await uploads.findOneAndUpdate(
    {
      _id: ticket?._id ?? "",
      userId,
      status: "pending",
    },
    {
      $set: {
        status: "complete",
        bytes: input.bytes,
        createdAt: now,
        ...(input.name ? { name: input.name } : {}),
      },
      $unset: { expiresAt: "" },
    },
    { returnDocument: "after" }
  )
  if (completed) return toLibraryItem(completed)
  // A replay of an upload already recorded answers with the stored item.
  const existing = await uploads.findOne({
    userId,
    publicUrl: input.publicUrl,
    status: "complete",
  })
  if (existing) return toLibraryItem(existing)
  throw new UserError(notFound)
}

async function storedWithSize(key: string, bytes: number): Promise<boolean> {
  try {
    const info = await getStorage().statObject(key)
    return info !== null && info.bytes === bytes
  } catch (caught) {
    console.error("[uploads] could not check the stored upload", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    throw new UserError("Uploads are unavailable right now.")
  }
}

/** Validates action input; the message names the problem, never echoes the input. */
function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = issue?.path.join(".")
    throw new UserError(
      field ? `Invalid ${field}.` : "Invalid request. Reload and try again."
    )
  }
  return result.data
}

function isRunSource(
  doc: GenerationDocument
): doc is GenerationDocument & RunSource {
  return (RUN_SURFACES as readonly string[]).includes(doc.surface)
}

function label(doc: GenerationDocument): string {
  return MODELS.find((model) => model.id === doc.modelId)?.label ?? doc.modelId
}

function toProject(doc: ProjectDocument): Project {
  return {
    id: doc._id,
    name: doc.name,
    createdAt: doc.createdAt.getTime(),
    updatedAt: doc.updatedAt.getTime(),
  }
}

function toLibraryItem(doc: UploadDocument): AssetLibraryItem {
  return {
    // The URL is the selection id, as everywhere else in the picker.
    id: doc.publicUrl,
    src: doc.publicUrl,
    kind: doc.kind,
    ...(doc.name ? { name: doc.name } : {}),
    source: "upload",
    createdAt: doc.createdAt.getTime(),
  }
}
