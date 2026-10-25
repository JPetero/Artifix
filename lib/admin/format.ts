import type { PricingRuleInput } from "@/lib/db/schemas"

/**
 * Plain-language helpers for the /admin pages. Pure and client-safe.
 */

export const RULE_TYPE_LABELS: Readonly<
  Record<PricingRuleInput["type"], string>
> = {
  per_second: "Per generated second",
  per_image: "Per image",
  per_source_second: "Per source second",
  seedance_tokens: "Video tokens",
  flat: "Flat per job",
  per_character: "Per 1,000 characters",
  token_reserve: "Token reserve (settled on usage)",
}

const UNIT: Readonly<Record<PricingRuleInput["type"], string>> = {
  per_second: "/s",
  per_image: "/image",
  per_source_second: "/source s",
  seedance_tokens: "/1k tokens",
  flat: "/job",
  per_character: "/1k characters",
  token_reserve: "/1M tokens",
}

export function usd(value: number): string {
  return `$${Number(value.toFixed(4))}`
}

/** "Per generated second · $0.042–$0.15/s · 3 rates". */
export function summarizeRule(rule: PricingRuleInput): string {
  const label = RULE_TYPE_LABELS[rule.type]
  if (rule.type === "flat")
    return rule.usd > 0
      ? `${label} · ${usd(rule.usd)}${UNIT.flat}`
      : "No price yet ($0 placeholder)"
  if (rule.type === "token_reserve") {
    const rates = rule.usdPerMillion
    return `${label} · text ${usd(rates.textInput)}, image in ${usd(rates.imageInput)}, image out ${usd(rates.imageOutput)}${UNIT.token_reserve} · ${Object.keys(rule.outputPatches).length} qualities`
  }
  const values = rule.rates.map((rate) => rate.usd)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = min === max ? usd(min) : `${usd(min)}–${usd(max)}`
  const count = rule.rates.length
  return `${label} · ${range}${UNIT[rule.type]} · ${count} ${count === 1 ? "rate" : "rates"}`
}

/** "key=value, key=value" for a rate's `when`; "any settings" when empty. */
export function whenLabel(
  when: Readonly<Record<string, string | number | boolean>> | undefined
): string {
  const entries = Object.entries(when ?? {})
  if (entries.length === 0) return "any settings"
  return entries.map(([key, value]) => `${key}=${String(value)}`).join(", ")
}

/** Parses "key=value, key=value" back into a `when` map (numbers and booleans typed). */
export function parseWhen(
  text: string
): Record<string, string | number | boolean> | { error: string } {
  const out: Record<string, string | number | boolean> = {}
  const trimmed = text.trim()
  if (!trimmed || trimmed === "any settings") return out
  for (const part of trimmed.split(",")) {
    const [rawKey, ...rest] = part.split("=")
    const key = rawKey?.trim()
    const raw = rest.join("=").trim()
    if (!key || !raw) return { error: `"${part.trim()}" is not key=value.` }
    if (raw === "true" || raw === "false") out[key] = raw === "true"
    else if (/^-?\d+(?:\.\d+)?$/.test(raw)) out[key] = Number(raw)
    else out[key] = raw
  }
  return out
}

/** A short, single-line preview of a prompt for moderation lists. */
export function promptPreview(prompt: string, max = 80): string {
  const line = prompt.replace(/\s+/g, " ").trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** "4.2 s", "3 min 05 s". */
export function formatDuration(ms: number): string {
  if (!(ms >= 0)) return "—"
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  return `${minutes} min ${String(rest).padStart(2, "0")} s`
}
