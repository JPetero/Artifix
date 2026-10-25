import "server-only"

import { ObjectId, type Filter } from "mongodb"
import { z } from "zod"

import { MODELS, resolveModelId } from "@/generation/catalog"
import { BRAND_NAME } from "@/lib/brand"
import { getCollections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4, type GenerationDocument } from "@/lib/db/schemas"
import { getActivePreset } from "@/lib/presets/read"
import { hashIdentifier } from "@/lib/rate-limit"
import { UserError } from "@/lib/studio/action-result"

import { publicFilter, publishBlocker } from "./rules"
import {
  recreateHref,
  type CommunityItem,
  type CommunityKind,
  type CommunityPage,
  type PublicAuthor,
  type PublicGeneration,
  type PublicOutput,
} from "./types"

/**
 * Public reads (brief §9 /community, /g/[id]; §10): only generations their
 * owners published, still completed, not deleted, with every output in our
 * storage. A prompt leaves the server only through these reads, so it is
 * public only once published. Authors are anonymized: a stable handle and
 * one initial, never an email or a name.
 */

export const COMMUNITY_PAGE_SIZE = 24
const MAX_PAGE = 48

type PublicDoc = Pick<
  GenerationDocument,
  | "_id"
  | "userId"
  | "surface"
  | "modelId"
  | "prompt"
  | "settings"
  | "status"
  | "outputs"
  | "deletedAt"
  | "copyPending"
  | "isPublic"
  | "publishedAt"
  | "presetId"
  | "createdAt"
>

const PROJECTION = {
  _id: 1,
  userId: 1,
  surface: 1,
  modelId: 1,
  prompt: 1,
  settings: 1,
  status: 1,
  outputs: 1,
  deletedAt: 1,
  copyPending: 1,
  isPublic: 1,
  publishedAt: 1,
  presetId: 1,
  createdAt: 1,
} as const

/** `<publishedAt ms>.<uuid>`, as the feed hands it out. */
const cursorSchema = z
  .string()
  .regex(/^\d{1,15}\.[0-9a-f-]{36}$/)
  .transform((value) => {
    const [ms, id] = value.split(".")
    return { publishedAt: new Date(Number(ms)), id: id! }
  })

const communityQuerySchema = z.object({
  cursor: cursorSchema.nullish(),
  kind: z.enum(["all", "image", "video"]).default("all"),
  limit: z.int().min(1).max(MAX_PAGE).optional(),
})

function modelLabel(modelId: string): string {
  const id = resolveModelId(modelId)?.model ?? modelId
  return MODELS.find((model) => model.id === id)?.label ?? BRAND_NAME
}

function publicOutputs(doc: PublicDoc): PublicOutput[] {
  return doc.outputs.flatMap((output) =>
    output.kind === "image" || output.kind === "video"
      ? [
          {
            kind: output.kind,
            url: output.url,
            ...(output.width ? { width: output.width } : {}),
            ...(output.height ? { height: output.height } : {}),
            ...(output.durationSec ? { durationSec: output.durationSec } : {}),
          },
        ]
      : []
  )
}

function aspectOf(output: PublicOutput, settings: PublicDoc["settings"]) {
  if (output.width && output.height) return output.width / output.height
  const raw = settings.aspectRatio ?? settings.aspect_ratio
  if (typeof raw === "string") {
    const [w, h] = raw.split(/[:x/]/).map(Number)
    if (w && h) return w / h
  }
  return 1
}

/** The handle and initial for each author id, in one users read. */
async function authorsFor(
  userIds: readonly string[]
): Promise<Map<string, PublicAuthor>> {
  const unique = [...new Set(userIds)]
  const initials = new Map<string, string>()
  const valid = unique.filter((id) => ObjectId.isValid(id))
  if (valid.length > 0) {
    const { users } = await getCollections()
    const docs = await users
      .find(
        { _id: { $in: valid.map((id) => new ObjectId(id)) } },
        { projection: { name: 1, email: 1 } }
      )
      .toArray()
    for (const doc of docs) {
      const source = (doc.name || doc.email || "").trim()
      const letter = source.match(/[a-z0-9]/i)?.[0]
      if (letter) initials.set(doc._id.toHexString(), letter.toUpperCase())
    }
  }
  return new Map(
    unique.map((id) => {
      const handle = `creator-${hashIdentifier(`community-author:${id}`).slice(0, 6)}`
      return [id, { handle, initial: initials.get(id) ?? "C" }]
    })
  )
}

function toItem(doc: PublicDoc, author: PublicAuthor): CommunityItem | null {
  if (!doc.isPublic || !doc.publishedAt || publishBlocker(doc) !== null)
    return null
  const outputs = publicOutputs(doc)
  const cover = outputs[0]
  if (!cover || (doc.surface !== "image" && doc.surface !== "video"))
    return null
  return {
    id: doc._id,
    surface: doc.surface,
    cover,
    outputCount: outputs.length,
    aspect: aspectOf(cover, doc.settings),
    modelLabel: modelLabel(doc.modelId),
    prompt: doc.prompt,
    author,
    publishedAt: doc.publishedAt.getTime(),
  }
}

/** One page of the public feed, newest published first. */
export async function listCommunityFeed(
  options: {
    cursor?: string | null
    kind?: CommunityKind
    limit?: number
    /** Only generations made with this effect (its slug). */
    presetId?: string
  } = {}
): Promise<CommunityPage> {
  const result = communityQuerySchema.safeParse({
    cursor: options.cursor ?? null,
    kind: options.kind ?? "all",
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  })
  if (!result.success) {
    const field = result.error.issues[0]?.path.join(".")
    throw new UserError(field ? `Invalid ${field}.` : "Invalid request.")
  }
  const parsed = result.data
  const limit = parsed.limit ?? COMMUNITY_PAGE_SIZE
  if (!isDatabaseConfigured()) return { items: [], nextCursor: null }
  const { generations } = await getCollections()
  const filter: Filter<GenerationDocument> = {
    ...publicFilter(),
    ...(parsed.kind !== "all" ? { surface: parsed.kind } : {}),
    ...(options.presetId ? { presetId: options.presetId } : {}),
    ...(parsed.cursor
      ? {
          $or: [
            { publishedAt: { $lt: parsed.cursor.publishedAt } },
            {
              publishedAt: parsed.cursor.publishedAt,
              _id: { $lt: parsed.cursor.id },
            },
          ],
        }
      : {}),
  }
  const docs = (await generations
    .find(filter, { projection: PROJECTION })
    .sort({ publishedAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()) as PublicDoc[]
  const page = docs.slice(0, limit)
  const authors = await authorsFor(page.map((doc) => doc.userId))
  const last = page.at(-1)
  return {
    items: page.flatMap((doc) => toItem(doc, authors.get(doc.userId)!) ?? []),
    nextCursor:
      docs.length > limit && last?.publishedAt
        ? `${last.publishedAt.getTime()}.${last._id}`
        : null,
  }
}

/**
 * A published generation for `/g/[id]`, or null (unknown, private, deleted,
 * or media no longer in storage). `viewerId` only decides `isOwner`.
 */
export async function getPublicGeneration(
  id: string,
  viewerId?: string | null
): Promise<PublicGeneration | null> {
  if (!uuidV4.safeParse(id).success || !isDatabaseConfigured()) return null
  const { generations } = await getCollections()
  const doc = (await generations.findOne(
    { _id: id, ...publicFilter() },
    { projection: PROJECTION }
  )) as PublicDoc | null
  if (!doc) return null
  const authors = await authorsFor([doc.userId])
  const item = toItem(doc, authors.get(doc.userId)!)
  if (!item) return null
  const preset = doc.presetId ? await getActivePreset(doc.presetId) : null
  const resolvedModel = resolveModelId(doc.modelId)?.model ?? doc.modelId
  return {
    ...item,
    modelId: resolvedModel,
    outputs: publicOutputs(doc),
    settings: { ...doc.settings },
    createdAt: doc.createdAt.getTime(),
    ...(preset ? { preset: { slug: preset.slug, title: preset.title } } : {}),
    isOwner: Boolean(viewerId) && viewerId === doc.userId,
    recreateHref: recreateHref(doc.surface, resolvedModel, doc._id),
  }
}

/** What the generator prefills for `?recreate=<generationId>`. */
export type RecreateSource = {
  generationId: string
  surface: GenerationDocument["surface"]
  /** The current catalog id (renamed ids are mapped); may be hidden now. */
  modelId: string
  /** Settings to apply on top of the renamed id's own (`RenamedModel.settings`). */
  settings: Record<string, string | number | boolean>
  prompt: string
  /** The effect slug it was made with, if any. */
  presetId?: string
  /** The input mode a renamed id stood for. */
  inputMode?: string
  /**
   * Input media, only when the viewer owns the generation: another user's
   * uploads are never reusable (decision 8.3).
   */
  media: GenerationDocument["media"]
  /** True when it is the viewer's own generation (public or not). */
  own: boolean
}

/**
 * The recreate contract: a published generation, or one of the viewer's
 * own (any terminal state, not deleted). Null otherwise, so a private
 * prompt never reaches another user.
 */
export async function getRecreateSource(
  id: string,
  viewerId?: string | null
): Promise<RecreateSource | null> {
  if (!uuidV4.safeParse(id).success || !isDatabaseConfigured()) return null
  const { generations } = await getCollections()
  const doc = await generations.findOne(
    {
      _id: id,
      deletedAt: { $exists: false },
      $or: [
        ...(viewerId ? [{ userId: viewerId }] : []),
        { isPublic: true, status: "completed" as const },
      ],
    },
    {
      projection: {
        _id: 1,
        userId: 1,
        surface: 1,
        modelId: 1,
        prompt: 1,
        settings: 1,
        media: 1,
        presetId: 1,
      },
    }
  )
  if (!doc) return null
  const own = Boolean(viewerId) && doc.userId === viewerId
  const renamed = resolveModelId(doc.modelId)
  return {
    generationId: doc._id,
    surface: doc.surface,
    modelId: renamed?.model ?? doc.modelId,
    settings: { ...renamed?.settings, ...doc.settings },
    prompt: doc.prompt,
    ...(doc.presetId ? { presetId: doc.presetId } : {}),
    ...(renamed?.inputMode ? { inputMode: renamed.inputMode } : {}),
    media: own ? doc.media : [],
    own,
  }
}
