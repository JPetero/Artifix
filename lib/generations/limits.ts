import "server-only"

import type { Surface } from "@/generation/catalog/types"
import { concurrencyFor } from "@/lib/billing/plans"
import type { UserDocument } from "@/lib/db/schemas"

/**
 * Parallel generations a user may have in flight on a surface (brief §7):
 * the plan's numbers from lib/billing/plans.ts (Free 1 per surface, Starter
 * 4 image / 2 video, Plus 8 / 6, Ultra 12 / 8). Checked inside the submit
 * transaction. An unknown or missing plan counts as Free.
 */
export function concurrencyLimit(input: {
  plan: UserDocument["plan"] | undefined
  surface: Surface
}): number {
  return concurrencyFor(input.plan, input.surface)
}
