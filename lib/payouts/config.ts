import "server-only"

import { PAYOUT_FEATURES, type PayoutFeature } from "@/lib/env-schema"
import { getEnv } from "@/lib/env"

/**
 * Whether a payout provider group (lib/env-schema.ts PAYOUT_FEATURES) has
 * every required variable set and valid. Invalid values read as unset, and
 * boot reports them.
 */
export function isPayoutProviderConfigured(group: PayoutFeature): boolean {
  const env = getEnv()
  return PAYOUT_FEATURES[group].required.every(
    (key) => env[key] !== undefined && env[key] !== ""
  )
}
