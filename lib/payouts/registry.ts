import "server-only"

import type { PayoutMethodId } from "@/lib/db/schemas"

import { gcashProvider } from "./providers/gcash"
import { mockProvider } from "./providers/mock"
import { paypalProvider } from "./providers/paypal"
import { stripeConnectProvider } from "./providers/stripe-connect"
import { wiseProvider } from "./providers/wise"
import type { PayoutProvider } from "./types"

/**
 * Every payout method, in the order the picker shows them. Adding a method
 * means one provider file and one entry here (plus PAYOUT_METHODS in
 * lib/db/schemas.ts).
 */
export const PROVIDERS: Record<PayoutMethodId, PayoutProvider> = {
  stripe_connect: stripeConnectProvider,
  paypal: paypalProvider,
  wise: wiseProvider,
  gcash: gcashProvider,
  mock: mockProvider,
}

export function getProvider(id: PayoutMethodId): PayoutProvider {
  return PROVIDERS[id]
}

export type MethodOption = {
  id: PayoutMethodId
  label: string
  description: string
}

/** The methods this deployment can pay through (unconfigured ones are hidden). */
export function availableMethods(): MethodOption[] {
  return Object.values(PROVIDERS)
    .filter((provider) => provider.isConfigured())
    .map(({ id, label, description }) => ({ id, label, description }))
}
