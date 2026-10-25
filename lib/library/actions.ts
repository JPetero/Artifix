"use server"

import { z } from "zod"

import { MODELS, resolveModelId } from "@/generation/catalog"
import type { Surface } from "@/generation/catalog/types"
import { getCurrentUserId } from "@/lib/auth/current-user"
import {
  publishOwned,
  COMMUNITY_RATE_LIMITS,
  limitCommunity,
} from "@/lib/community/publish"
import { COMMUNITY_MESSAGES } from "@/lib/community/rules"
import {
  isTerminalStatus,
  uuidV4,
  type GenerationDocument,
} from "@/lib/db/schemas"
import { getStorage } from "@/lib/storage"
import { userPrefix } from "@/lib/storage/keys"
import { UserError } from "@/lib/studio/action-result"
import { deleteGeneration } from "@/lib/studio/actions"
import { toRunRecord, type RunSource } from "@/lib/studio/history"
import { libraryCollections, runAction } from "@/lib/studio/server-db"

import type {
  BulkResult,
  LibraryPageResult,
  LibraryRecord,
  LibraryResult,
  LibraryUpload,
  LibraryUploadsResult,
  ProjectSummariesResult,
  ProjectSummary,
} from "./types"

/**
 * Library server actions (brief §9 /assets, /projects/[id]; decision 5.3).
 * Every action resolves the session user itself and scopes each query by
 * `userId`: another user's generation, project or upload answers "not
 * found", never "forbidden" (brief §5, §10). Bulk deletes reuse the
 * studio's deleteGeneration (terminal runs only, soft delete, purge), and
 * bulk publish uses the community rules (lib/community/publish.ts).
 */

const SIGN_IN = "Sign in to manage your library."
const NOT_FOUND = "Generation not found."
const PROJECT_NOT_FOUND = "Project not found."
const MAX_BULK = 60
const DEFAULT_PAGE = 60
const MAX_PAGE = 100
const MAX_UPLOADS = 200
const RUN_SURFACES: readonly Surface[] = ["image", "video", "audio"]

const idList = z
  .array(uuidV4)
  .min(1)
  .max(MAX_BULK)
  .transform((ids) => [...new Set(ids)])

const moveInput = z.object({ ids: idList, projectId: uuidV4.nullable() })
const bulkInput = z.object({ ids: idList })
const uploadInput = z.object({ id: uuidV4 })

const cursorSchema = z
  .string()
  .regex(/^\d{1,15}\.[0-9a-f-]{36}$/, "Invalid cursor")
  .transform((value) => {
    const [ms, id] = value.split(".")
    return { createdAt: new Date(Number(ms)), id: id! }
  })

const pageInput = z
  .object({
    cursor: cursorSchema.nullish(),
    surface: z.enum(["image", "video", "audio"]).optional(),
    projectId: uuidV4.optional(),
    limit: z.int().min(1).max(MAX_PAGE).optional(),
  })
  .default({})

/**
 * Moves generations into one of the user's projects, or out of any project
 * (`projectId: null`). All or nothing: when any id is not the user's (or is
 * deleted), nothing moves and the answer is "not found".
 */
export async function moveToProject(
  data: { ids: string[]; projectId: string | null } | unknown
): Promise<BulkResult> {
  return bulk(async () => {
    const { ids, projectId } = parse(moveInput, data)
    const userId = await signedIn()
    const { generations, projects } = await libraryCollections()
    if (projectId) {
      const project = await projects.countDocuments(
        { _id: projectId, userId },
        { limit: 1 }
      )
      if (!project) throw new UserError(PROJECT_NOT_FOUND)
    }
    const owned = { _id: { $in: ids }, userId, deletedAt: { $exists: false } }
    if ((await generations.countDocuments(owned)) !== ids.length)
      throw new UserError(NOT_FOUND)
    const now = new Date()
    const result = await generations.updateMany(
      owned,
      projectId
        ? { $set: { projectId, updatedAt: now } }
        : { $unset: { projectId: "" }, $set: { updatedAt: now } }
    )
    if (projectId)
      await projects.updateOne(
        { _id: projectId, userId },
        { $set: { updatedAt: now } }
      )
    return { count: result.matchedCount, failed: [] }
  })
}

/**
 * Deletes several generations, one by one through the studio's
 * deleteGeneration (finished runs only; a soft delete, then the purge).
 * Published ones leave Community with them.
 */
export async function deleteGenerations(
  data: { ids: string[] } | unknown
): Promise<BulkResult> {
  return bulk(async () => {
    const { ids } = parse(bulkInput, data)
    const userId = await signedIn()
    const deleted: string[] = []
    const failed: string[] = []
    let error: string | undefined
    for (const id of ids) {
      const result = await deleteGeneration(id)
      if (result.ok) deleted.push(id)
      else {
        failed.push(id)
        error ??= result.error
      }
    }
    if (deleted.length > 0) {
      const { generations } = await libraryCollections()
      await generations.updateMany(
        { _id: { $in: deleted }, userId, deletedAt: { $exists: true } },
        { $set: { isPublic: false }, $unset: { publishedAt: "" } }
      )
    }
    return { count: deleted.length, failed, ...(error ? { error } : {}) }
  })
}

/** Publishes several of the user's generations (each under the community rules). */
export async function publishGenerations(
  data: { ids: string[] } | unknown
): Promise<BulkResult> {
  return bulk(async () => {
    const { ids } = parse(bulkInput, data)
    const userId = await signedIn(COMMUNITY_MESSAGES.signInPublish)
    await limitCommunity(
      COMMUNITY_RATE_LIMITS.publish,
      userId,
      COMMUNITY_MESSAGES.publishLimit
    )
    let count = 0
    const failed: string[] = []
    let error: string | undefined
    for (const id of ids) {
      try {
        await publishOwned(userId, id)
        count += 1
      } catch (caught) {
        if (!(caught instanceof UserError)) throw caught
        failed.push(id)
        error ??= caught.message
      }
    }
    return { count, failed, ...(error ? { error } : {}) }
  })
}

/**
 * Removes one of the user's uploads: its library row, then (best effort)
 * the stored file. An upload a generation in progress is still using
 * stays until that run finishes.
 */
export async function deleteUpload(
  data: { id: string } | unknown
): Promise<LibraryResult> {
  const result = await runAction("library", async () => {
    const { id } = parse(uploadInput, data)
    const userId = await signedIn()
    const { uploads, generations } = await libraryCollections()
    const upload = await uploads.findOne({
      _id: id,
      userId,
      status: "complete",
    })
    if (!upload) throw new UserError("Upload not found.")
    const inUse = await generations.countDocuments(
      {
        userId,
        "media.url": upload.publicUrl,
        status: { $in: ["pending_submit", "queued", "in_progress"] },
      },
      { limit: 1 }
    )
    if (inUse)
      throw new UserError(
        "A generation in progress is using this upload. Try again once it finishes."
      )
    await uploads.deleteOne({ _id: id, userId })
    if (upload.key?.startsWith(userPrefix(userId))) {
      try {
        await getStorage().deleteObject(upload.key)
      } catch (caught) {
        console.error("[library] could not delete an uploaded file", {
          name: caught instanceof Error ? caught.name : typeof caught,
        })
      }
    }
    return null
  })
  return result.ok ? { ok: true } : { ok: false, error: result.error }
}

/**
 * One page of the user's generations, newest first, optionally one surface
 * or one project (server-side, so a tab or a project never drains the
 * whole history to fill a screen).
 */
export async function listLibraryGenerations(
  data?: unknown
): Promise<LibraryPageResult> {
  return runAction("library", async () => {
    const {
      cursor,
      surface,
      projectId,
      limit = DEFAULT_PAGE,
    } = parse(pageInput, data)
    const userId = await getCurrentUserId()
    if (!userId) return { records: [], nextCursor: null }
    const { generations } = await libraryCollections()
    const docs = await generations
      .find({
        userId,
        deletedAt: { $exists: false },
        surface: surface ?? { $in: [...RUN_SURFACES] },
        ...(projectId ? { projectId } : {}),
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
      records: page.filter(isRunSource).map(toLibraryRecord),
      nextCursor:
        docs.length > limit && last
          ? `${last.createdAt.getTime()}.${last._id}`
          : null,
    }
  })
}

/** The user's projects with their generation counts and a cover image. */
export async function listProjectSummaries(): Promise<ProjectSummariesResult> {
  return runAction("projects", async () => {
    const userId = await getCurrentUserId()
    if (!userId) return []
    const { projects, generations } = await libraryCollections()
    const docs = await projects
      .find({ userId })
      .sort({ updatedAt: -1 })
      .limit(500)
      .toArray()
    if (docs.length === 0) return []
    const ids = docs.map((doc) => doc._id)
    const live = {
      userId,
      projectId: { $in: ids },
      deletedAt: { $exists: false },
    }
    const counts = await generations
      .aggregate<{ _id: string; count: number }>([
        { $match: live },
        { $group: { _id: "$projectId", count: { $sum: 1 } } },
      ])
      .toArray()
    const covers = await generations
      .aggregate<{ _id: string; outputs: GenerationDocument["outputs"] }>([
        {
          $match: { ...live, status: "completed", "outputs.kind": "image" },
        },
        { $sort: { createdAt: -1, _id: -1 } },
        { $group: { _id: "$projectId", outputs: { $first: "$outputs" } } },
      ])
      .toArray()
    const countBy = new Map(counts.map((row) => [row._id, row.count]))
    const coverBy = new Map(
      covers.map((row) => [
        row._id,
        row.outputs.find((output) => output.kind === "image")?.url,
      ])
    )
    return docs.map((doc): ProjectSummary => {
      const cover = coverBy.get(doc._id)
      return {
        id: doc._id,
        name: doc.name,
        generationCount: countBy.get(doc._id) ?? 0,
        updatedAt: doc.updatedAt.getTime(),
        ...(cover ? { cover } : {}),
      }
    })
  })
}

/** The Uploads tab: the user's recorded uploads, newest first. */
export async function listLibraryUploads(): Promise<LibraryUploadsResult> {
  return runAction("uploads", async () => {
    const userId = await getCurrentUserId()
    if (!userId) return []
    const { uploads } = await libraryCollections()
    const docs = await uploads
      .find({ userId, status: "complete" })
      .sort({ createdAt: -1 })
      .limit(MAX_UPLOADS)
      .toArray()
    return docs.map((doc): LibraryUpload => ({
      id: doc._id,
      url: doc.publicUrl,
      kind: doc.kind,
      ...(doc.name ? { name: doc.name } : {}),
      contentType: doc.contentType,
      bytes: doc.bytes,
      createdAt: doc.createdAt.getTime(),
    }))
  })
}

// helpers -------------------------------------------------------------------

async function signedIn(message: string = SIGN_IN): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(message)
  return userId
}

async function bulk(
  body: () => Promise<{ count: number; failed: string[]; error?: string }>
): Promise<BulkResult> {
  const result = await runAction("library", body)
  if (!result.ok) return result
  return { ok: true, ...result.data }
}

function isRunSource(
  doc: GenerationDocument
): doc is GenerationDocument & RunSource {
  return (RUN_SURFACES as readonly string[]).includes(doc.surface)
}

function label(modelId: string): string {
  const id = resolveModelId(modelId)?.model ?? modelId
  return MODELS.find((model) => model.id === id)?.label ?? modelId
}

function toLibraryRecord(doc: GenerationDocument & RunSource): LibraryRecord {
  return {
    ...toRunRecord(doc, label(doc.modelId)),
    isPublic: doc.isPublic === true && isTerminalStatus(doc.status),
  }
}

/** Validates action input; the message names the field, never echoes it. */
function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data)
  if (!result.success) {
    const field = result.error.issues[0]?.path.join(".")
    throw new UserError(
      field ? `Invalid ${field}.` : "Invalid request. Reload and try again."
    )
  }
  return result.data
}
