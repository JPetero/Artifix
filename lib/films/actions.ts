"use server"

import { getCurrentUserId } from "@/lib/auth/current-user"
import { mediaUrlSchema, uuidV4, type FilmDocument } from "@/lib/db/schemas"
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit"
import { UserError, type ActionResult } from "@/lib/studio/action-result"
import { libraryCollections, runAction } from "@/lib/studio/server-db"

import {
  isFilmAspect,
  MAX_FILMS_PER_USER,
  TITLE_MAX,
  validateFilm,
  validateTitle,
  type Film,
} from "./model"
import { DEFAULT_AUDIO_MIX, DEFAULT_GRADE } from "./timeline"
import { isOwnedMedia, toFilm } from "./read"

/**
 * Video Studio film actions (decision 13.79). Every action resolves the
 * session user itself and scopes each query by `userId`: another user's
 * film answers "not found", never "forbidden" (brief §5, §10). Cast ids
 * that are not the user's own members are dropped; every new frame must be
 * the user's own image and every new clip the user's own video.
 */

const SIGN_IN = "Sign in to make films."
const NOT_FOUND = "Film not found."
const LABEL = "films"

const HOUR = 60 * 60 * 1000

const FILM_RATE_LIMITS = {
  create: { scope: "films:create", limit: 30, windowMs: HOUR },
  write: { scope: "films:write", limit: 60, windowMs: 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>

export async function createFilm(
  data: { title: string; aspect: string } | unknown
): Promise<ActionResult<{ id: string }>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const record = isRecord(data) ? data : {}
    const title = validateTitle(record.title)
    if (!title.ok) throw new UserError(title.error)
    if (!isFilmAspect(record.aspect))
      throw new UserError("Pick an aspect ratio.")
    await limit(
      FILM_RATE_LIMITS.create,
      userId,
      "You started several films in a short time. Try again in an hour."
    )
    const { films } = await libraryCollections()
    const count = await films.countDocuments(
      { userId },
      { limit: MAX_FILMS_PER_USER }
    )
    if (count >= MAX_FILMS_PER_USER)
      throw new UserError(
        `You can keep up to ${MAX_FILMS_PER_USER} films. Delete one first.`
      )
    const now = new Date()
    const doc: FilmDocument = {
      _id: crypto.randomUUID(),
      userId,
      title: title.value,
      aspect: record.aspect,
      styleId: null,
      voiceId: null,
      musicPrompt: "",
      musicUrl: null,
      texts: [],
      audio: { ...DEFAULT_AUDIO_MIX },
      grade: { ...DEFAULT_GRADE },
      platform: null,
      clips: [],
      createdAt: now,
      updatedAt: now,
    }
    await films.insertOne(doc)
    return { id: doc._id }
  })
}

/** Saves the whole film (title, aspect and clips). */
export async function updateFilm(
  data: { id: string } | unknown
): Promise<ActionResult<Film>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const record = isRecord(data) ? data : {}
    const id = uuidV4.safeParse(record.id)
    if (!id.success) throw new UserError(NOT_FOUND)
    const check = validateFilm(record)
    if (!check.ok) throw new UserError(check.error)
    await limit(
      FILM_RATE_LIMITS.write,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const collections = await libraryCollections()
    const current = await collections.films.findOne({ _id: id.data, userId })
    if (!current) throw new UserError(NOT_FOUND)
    const film = check.value

    const known = new Set(
      [
        current.musicUrl,
        current.logo?.url ?? null,
        ...(current.pip ?? []).map((item) => item.url),
        ...current.clips.flatMap((clip) => [
          clip.frameUrl,
          clip.videoUrl,
          clip.narrationUrl,
        ]),
      ].filter((url): url is string => !!url)
    )
    const media: [string | null, "image" | "video" | "audio"][] = [
      [film.musicUrl, "audio"],
      [film.logo?.url ?? null, "image"],
      ...(film.pip ?? []).map(
        (item) =>
          [item.url, item.kind] as [string | null, "image" | "video" | "audio"]
      ),
      ...film.clips.flatMap(
        (clip) =>
          [
            [clip.frameUrl, "image"],
            [clip.videoUrl, "video"],
            [clip.narrationUrl, "audio"],
          ] as [string | null, "image" | "video" | "audio"][]
      ),
    ]
    {
      for (const [url, kind] of media) {
        if (!url || known.has(url)) continue
        const owned =
          mediaUrlSchema.safeParse(url).success &&
          (await isOwnedMedia(collections, userId, url, kind))
        if (!owned)
          throw new UserError(
            "Use frames, clips and audio from your own library."
          )
        known.add(url)
      }
    }

    // Cast references must be the user's own members of the right kind.
    const castIds = [
      ...new Set(
        film.clips.flatMap((clip) =>
          [clip.characterId, clip.locationId, ...clip.productIds].filter(
            (value): value is string => !!value
          )
        )
      ),
    ]
    const members = castIds.length
      ? await collections.castMembers
          .find(
            { _id: { $in: castIds }, userId },
            { projection: { _id: 1, kind: 1, "looks.id": 1 } }
          )
          .toArray()
      : []
    const byId = new Map(members.map((member) => [member._id, member]))
    const isKind = (value: string | null, kind: string) =>
      value !== null && byId.get(value)?.kind === kind
    const clips = film.clips.map((clip) => {
      const character = isKind(clip.characterId, "character")
        ? byId.get(clip.characterId!)
        : undefined
      return {
        ...clip,
        characterId: character ? clip.characterId : null,
        lookId:
          character && character.looks.some((look) => look.id === clip.lookId)
            ? clip.lookId
            : null,
        locationId: isKind(clip.locationId, "location")
          ? clip.locationId
          : null,
        productIds: clip.productIds.filter((value) => isKind(value, "product")),
      }
    })

    const updated = await collections.films.findOneAndUpdate(
      { _id: id.data, userId },
      {
        $set: {
          title: film.title,
          aspect: film.aspect,
          styleId: film.styleId,
          voiceId: film.voiceId,
          musicPrompt: film.musicPrompt,
          musicUrl: film.musicUrl,
          texts: film.texts,
          audio: film.audio,
          grade: film.grade,
          platform: film.platform,
          logo: film.logo ?? null,
          pip: film.pip ?? [],
          clips,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" }
    )
    if (!updated) throw new UserError(NOT_FOUND)
    return toFilm(updated)
  })
}

export async function deleteFilm(
  data: { id: string } | unknown
): Promise<ActionResult<null>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const id = uuidV4.safeParse(isRecord(data) ? data.id : undefined)
    if (!id.success) throw new UserError(NOT_FOUND)
    await limit(
      FILM_RATE_LIMITS.write,
      userId,
      "Too many changes in a minute. Wait a moment."
    )
    const { films } = await libraryCollections()
    const result = await films.deleteOne({ _id: id.data, userId })
    if (result.deletedCount === 0) throw new UserError(NOT_FOUND)
    return null
  })
}

/**
 * Duplicates one of the user's films (decision 13.137): every clip, file,
 * caption and setting, titled "Copy of …", so a different edit can be
 * tried without touching the original. The files are already the user's;
 * nothing is copied in storage.
 */
export async function duplicateFilm(
  data: { id: string } | unknown
): Promise<ActionResult<{ id: string }>> {
  return runAction(LABEL, async () => {
    const userId = await signedIn()
    const id = uuidV4.safeParse(isRecord(data) ? data.id : undefined)
    if (!id.success) throw new UserError(NOT_FOUND)
    await limit(
      FILM_RATE_LIMITS.create,
      userId,
      "You started several films in a short time. Try again in an hour."
    )
    const { films } = await libraryCollections()
    const source = await films.findOne({ _id: id.data, userId })
    if (!source) throw new UserError(NOT_FOUND)
    const count = await films.countDocuments(
      { userId },
      { limit: MAX_FILMS_PER_USER }
    )
    if (count >= MAX_FILMS_PER_USER)
      throw new UserError(
        `You can keep up to ${MAX_FILMS_PER_USER} films. Delete one first.`
      )
    const now = new Date()
    const copy: FilmDocument = {
      ...source,
      _id: crypto.randomUUID(),
      title: copyTitle(source.title),
      createdAt: now,
      updatedAt: now,
    }
    await films.insertOne(copy)
    return { id: copy._id }
  })
}

/** "Copy of <title>", kept inside the title limit. */
function copyTitle(title: string): string {
  return `Copy of ${title}`.slice(0, TITLE_MAX).trim()
}

// helpers -------------------------------------------------------------------

async function signedIn(): Promise<string> {
  const userId = await getCurrentUserId()
  if (!userId) throw new UserError(SIGN_IN)
  return userId
}

async function limit(
  rule: RateLimitRule,
  userId: string,
  message: string
): Promise<void> {
  const result = await consumeRateLimit(rule, userId)
  if (!result.allowed) throw new UserError(message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
