/**
 * The Generate button's cost text, pure and client-safe (re-exported by
 * lib/billing/use-pricing.ts).
 */

export type CostLabelState = {
  status: "loading" | "ready" | "unavailable"
  credits: number | null
  waived: boolean
  estimated: boolean
  /** A token reserve (decision 13.36): the most the run costs. */
  upTo?: boolean
}

/** "✦ 60" / "Free (admin)" / "Unavailable" / "" (loading). */
export function costLabel(
  state: CostLabelState
): string {
  if (state.status === "loading") return ""
  if (state.status === "unavailable") return "Unavailable"
  if (state.waived) return "Free (admin)"
  const prefix = state.estimated ? "from " : state.upTo ? "up to " : ""
  return `✦ ${prefix}${(state.credits ?? 0).toLocaleString("en-US")}`
}

