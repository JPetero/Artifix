import { create } from "zustand"

import { uploadMedia } from "@/generation/upload"
import { mediaKindFromMime } from "@/generation/upload-contract"
import type { MediaKind } from "@/generation/catalog/types"

import { unwrap } from "./action-result"
import { listUploads, recordUpload } from "./actions"

export type AssetKind = MediaKind

/** A durable, submit-ready media reference: `src` is a public URL the platform can fetch. */
export interface AssetSelection {
  id: string
  src: string
  kind: AssetKind
  name?: string
}

export interface AssetLibraryItem extends AssetSelection {
  source: "upload" | "generation"
  createdAt: number
}

type UploadsState = {
  items: AssetLibraryItem[]
  /** True once the first listUploads() answer arrived. */
  loaded: boolean
  /** Why the library could not be loaded, for the dock's error line. */
  error: string | null
  /** Loads the user's uploads from the server; later calls refresh them. */
  load: () => Promise<void>
  add: (item: AssetLibraryItem) => void
  /** Hides an item in this view only; there is no server-side delete yet. */
  remove: (id: string) => void
  clearError: () => void
}

const MAX_ITEMS = 200

/** The user's uploaded references, kept in MongoDB (the `uploads` collection). */
export const useUploads = create<UploadsState>()((set) => ({
  items: [],
  loaded: false,
  error: null,
  load: async () => {
    try {
      const stored = unwrap(await listUploads())
      set((s) => {
        const ids = new Set(stored.map((i) => i.id))
        return {
          // Uploads recorded while the list was loading stay on top.
          items: [...s.items.filter((i) => !ids.has(i.id)), ...stored].slice(
            0,
            MAX_ITEMS
          ),
          loaded: true,
        }
      })
    } catch (caught) {
      set({
        error: caught instanceof Error ? caught.message : String(caught),
        loaded: true,
      })
    }
  },
  add: (item) =>
    set((s) => ({
      items: [item, ...s.items.filter((i) => i.id !== item.id)].slice(
        0,
        MAX_ITEMS
      ),
    })),
  remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
  clearError: () => set({ error: null }),
}))

export function kindOf(file: File): AssetKind {
  return mediaKindFromMime(file.type)
}

/** Record a reference only after the storage upload succeeds. */
export async function uploadAsset(file: File): Promise<AssetLibraryItem> {
  const { url } = await uploadMedia(file)
  const item = unwrap(
    await recordUpload({
      publicUrl: url,
      kind: kindOf(file),
      contentType: file.type,
      bytes: file.size,
      name: file.name.slice(0, 200),
    })
  )
  useUploads.getState().add(item)
  return item
}
