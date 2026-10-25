import type { Surface } from "@/generation/catalog/types"
import type { RunRecord } from "@/lib/studio/history"

/**
 * Library shapes (brief §9 /assets, /projects/[id]) shared by the server
 * actions and the browser. Plain data only.
 */

/** A bulk change: how many items changed, and which ids were refused. */
export type BulkResult =
  | {
      ok: true
      count: number
      /** Ids that were not changed; `error` says why for the first one. */
      failed: string[]
      error?: string
    }
  | { ok: false; error: string }

/** A single change. */
export type LibraryResult = { ok: true } | { ok: false; error: string }

/** A feed record plus what the library shows on top of the studio's. */
export type LibraryRecord = RunRecord & {
  /** Published to Community. */
  isPublic: boolean
}

export type LibraryFilter = {
  /** One surface (the Images / Videos / Audio tabs); all when unset. */
  surface?: Surface
  /** One project's generations; all when unset. */
  projectId?: string
}

export type LibraryPage = {
  records: LibraryRecord[]
  nextCursor: string | null
}

export type LibraryPageResult =
  { ok: true; data: LibraryPage } | { ok: false; error: string }

/** A project row for the sidebar, with server-side counts. */
export type ProjectSummary = {
  id: string
  name: string
  generationCount: number
  cover?: string
  updatedAt: number
}

export type ProjectSummariesResult =
  { ok: true; data: ProjectSummary[] } | { ok: false; error: string }

/** One upload in the Uploads tab. `id` is the upload's own id. */
export type LibraryUpload = {
  id: string
  url: string
  kind: "image" | "video" | "audio"
  name?: string
  contentType: string
  bytes: number
  createdAt: number
}

export type LibraryUploadsResult =
  { ok: true; data: LibraryUpload[] } | { ok: false; error: string }

/** The Assets tabs, in order (brief §9: All, Images, Videos, Audio, Uploads). */
export const LIBRARY_TABS = [
  { id: "all", label: "All" },
  { id: "image", label: "Images" },
  { id: "video", label: "Videos" },
  { id: "audio", label: "Audio" },
  { id: "uploads", label: "Uploads" },
] as const

export type LibraryTab = (typeof LIBRARY_TABS)[number]["id"]

export function isLibraryTab(value: unknown): value is LibraryTab {
  return LIBRARY_TABS.some((tab) => tab.id === value)
}
