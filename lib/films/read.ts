import "server-only"

import { getCollections, type Collections } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { uuidV4, type FilmDocument } from "@/lib/db/schemas"

import type { Film } from "./model"
import { DEFAULT_AUDIO_MIX, DEFAULT_CLIP_EDIT, DEFAULT_GRADE } from "./timeline"

/**
 * Server reads for Video Studio films (decision 13.79). Every read is scoped
 * by the session user's id, so another user's film reads exactly like a
 * missing one (a 404).
 */

export function toFilm(doc: FilmDocument): Film {
  return {
    id: doc._id,
    title: doc.title,
    aspect: doc.aspect,
    styleId: doc.styleId ?? null,
    voiceId: doc.voiceId ?? null,
    musicPrompt: doc.musicPrompt ?? "",
    musicUrl: doc.musicUrl ?? null,
    texts: (doc.texts ?? []).map((text) => ({ ...text })),
    audio: doc.audio ?? { ...DEFAULT_AUDIO_MIX },
    grade: doc.grade ?? { ...DEFAULT_GRADE },
    platform: doc.platform ?? null,
    logo: doc.logo ?? null,
    pip: doc.pip ?? [],
    clips: doc.clips.map((clip) => ({
      ...clip,
      productIds: [...clip.productIds],
      narration: clip.narration ?? "",
      narrationUrl: clip.narrationUrl ?? null,
      trimStart: clip.trimStart ?? DEFAULT_CLIP_EDIT.trimStart,
      trimEnd: clip.trimEnd ?? null,
      transition: clip.transition ?? DEFAULT_CLIP_EDIT.transition,
      speed: clip.speed ?? DEFAULT_CLIP_EDIT.speed,
      volume: clip.volume ?? DEFAULT_CLIP_EDIT.volume,
      still: clip.still ?? null,
    })),
    updatedAt: doc.updatedAt.getTime(),
  }
}

/** The user's films, most recently edited first. */
export async function listOwnedFilms(userId: string): Promise<Film[]> {
  if (!isDatabaseConfigured()) return []
  const { films } = await getCollections()
  const docs = await films
    .find({ userId })
    .sort({ updatedAt: -1 })
    .limit(100)
    .toArray()
  return docs.map(toFilm)
}

/** One of the user's films, or null (unknown, malformed or someone else's). */
export async function getOwnedFilm(
  id: string,
  userId: string
): Promise<Film | null> {
  if (!uuidV4.safeParse(id).success || !isDatabaseConfigured()) return null
  const { films } = await getCollections()
  const doc = await films.findOne({ _id: id, userId })
  return doc ? toFilm(doc) : null
}

/** True when `url` is one of the user's completed outputs or uploads of `kind`. */
export async function isOwnedMedia(
  collections: Pick<Collections, "generations" | "uploads">,
  userId: string,
  url: string,
  kind: "image" | "video" | "audio"
): Promise<boolean> {
  const output = await collections.generations.countDocuments(
    {
      userId,
      deletedAt: { $exists: false },
      status: "completed",
      outputs: {
        $elemMatch: { url, kind, unavailable: { $exists: false } },
      },
    },
    { limit: 1 }
  )
  if (output > 0) return true
  const upload = await collections.uploads.countDocuments(
    { userId, status: "complete", kind, publicUrl: url },
    { limit: 1 }
  )
  return upload > 0
}
