"use client"

/**
 * The filmstrip cache (decision 13.110): sampled track frames kept in this
 * browser's IndexedDB per video URL, so reopening a film shows them at once.
 * A per-viewer convenience: every call fails soft (private windows, blocked
 * storage), and the oldest strips go past MAX_STRIPS.
 */

export type CachedStrip = { times: number[]; images: string[] }

const DB = "artifix-filmstrips"
const STORE = "strips"
const MAX_STRIPS = 300

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB, 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE)
        store.createIndex("at", "at")
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function done<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}

export async function readStrip(url: string): Promise<CachedStrip | null> {
  try {
    const db = await open()
    if (!db) return null
    const row = (await done(
      db.transaction(STORE).objectStore(STORE).get(url)
    )) as (CachedStrip & { at: number }) | null
    return row && Array.isArray(row.times) && Array.isArray(row.images)
      ? { times: row.times, images: row.images }
      : null
  } catch {
    return null
  }
}

export async function saveStrip(url: string, strip: CachedStrip) {
  try {
    const db = await open()
    if (!db) return
    const store = db.transaction(STORE, "readwrite").objectStore(STORE)
    await done(store.put({ ...strip, at: Date.now() }, url))
    const count = (await done(store.count())) ?? 0
    if (count <= MAX_STRIPS) return
    // Drop the oldest strips past the cap.
    let extra = count - MAX_STRIPS
    const cursor = store.index("at").openCursor()
    cursor.onsuccess = () => {
      const at = cursor.result
      if (!at || extra <= 0) return
      at.delete()
      extra -= 1
      at.continue()
    }
  } catch {
    // A cache only: nothing to do.
  }
}
