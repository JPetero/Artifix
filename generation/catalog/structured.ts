/**
 * Structured setting values (Phase 6 generator): the catalog keeps every setting
 * value a primitive (`SettingValue`, and the stored `settings` of a
 * generation), so list- and object-shaped API fields travel as canonical
 * strings and are expanded only when the body is built:
 *
 * - `shots` (Kling multi-shot): a JSON array `[{"prompt":"…","duration":3}]`,
 *   sent as `multi_prompt: [{ prompt, duration }]`;
 * - `palette` (Recraft colours): `"#1a2b3c,#ffffff"`, sent as
 *   `[{ rgb: [26, 43, 60] }, { rgb: [255, 255, 255] }]`;
 * - `color` (Recraft background): `"#1a2b3c"`, sent as `{ rgb: [26, 43, 60] }`.
 *
 * Pure: shared by the browser (the editors) and the server (validation).
 */

export type Shot = { prompt: string; duration: number }

const HEX = /^#[0-9a-f]{6}$/i

/** A shot list from its stored JSON (or an array), or undefined when it is not one. */
export function decodeShots(raw: unknown): unknown[] | undefined {
  if (Array.isArray(raw)) return raw
  if (typeof raw !== "string") return undefined
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

/** True for `{ prompt: string, duration: number }`. */
export function isShotLike(value: unknown): value is Shot {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as Shot).prompt === "string" &&
    typeof (value as Shot).duration === "number" &&
    Number.isFinite((value as Shot).duration)
  )
}

/** The stored form of a shot list. */
export function encodeShots(shots: readonly Shot[]): string {
  return JSON.stringify(
    shots.map((shot) => ({ prompt: shot.prompt, duration: shot.duration }))
  )
}

/** Shots as the editor shows them: malformed entries are dropped. */
export function shotsOf(raw: unknown): Shot[] {
  return (decodeShots(raw) ?? []).filter(isShotLike).map((shot) => ({
    prompt: shot.prompt,
    duration: shot.duration,
  }))
}

/** Total seconds of a shot list (Kling bills the sum, usage notes). */
export function shotsDuration(shots: readonly Shot[]): number {
  return shots.reduce((total, shot) => total + shot.duration, 0)
}

/** "#AbC123" → "#abc123"; undefined when it is not a 6-digit hex colour. */
export function normalizeHex(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const text = value.trim()
  return HEX.test(text) ? text.toLowerCase() : undefined
}

/** The colours of a stored palette (or an array of hex strings), in order. */
export function paletteColors(raw: unknown): string[] {
  const parts =
    typeof raw === "string"
      ? raw.split(",")
      : Array.isArray(raw)
        ? raw.filter((item): item is string => typeof item === "string")
        : []
  return parts.map((part) => part.trim()).filter(Boolean)
}

/** The stored form of a palette. */
export function encodePalette(colors: readonly string[]): string {
  return colors.join(",")
}

/** "#1a2b3c" → `{ rgb: [26, 43, 60] }`, the documented RGB object. */
export function hexToRgbObject(hex: string): { rgb: [number, number, number] } {
  const value = normalizeHex(hex)
  if (!value) throw new Error(`Invalid colour ${hex}.`)
  return {
    rgb: [
      parseInt(value.slice(1, 3), 16),
      parseInt(value.slice(3, 5), 16),
      parseInt(value.slice(5, 7), 16),
    ],
  }
}
