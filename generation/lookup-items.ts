/** One option of a lookup setting, as the settings dialog renders it. */
export type LookupOption = { value: string; label: string; preview?: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The documented list shapes as options: `{ items: [{ id, name, preview_url }] }`
 * (genjutsu/restyle, "Available styles"), a bare `[{ id, name,
 * description, preview_url }]` (soul-2 and soul-standard, "List SOUL
 * styles") and a page `{ total, cursor, items: [{ id, name, cover_image }] }`
 * (Marketing Studio presets). Items without a uuid id or a name are skipped;
 * a preview (`preview_url`, else `cover_image`) is kept only when it is https.
 */
export function parseLookupItems(payload: unknown): LookupOption[] {
  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && "items" in payload
      ? (payload as { items: unknown }).items
      : undefined
  if (!Array.isArray(items)) return []
  const out: LookupOption[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!item || typeof item !== "object") continue
    const { id, name, preview_url, cover_image } = item as Record<
      string,
      unknown
    >
    if (typeof id !== "string" || !UUID.test(id) || seen.has(id)) continue
    if (typeof name !== "string" || !name.trim()) continue
    seen.add(id)
    const preview = [preview_url, cover_image].find(
      (url): url is string =>
        typeof url === "string" && url.startsWith("https://")
    )
    out.push({
      value: id,
      label: name.trim(),
      ...(preview ? { preview } : {}),
    })
  }
  return out
}
