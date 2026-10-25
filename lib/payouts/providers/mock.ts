import "server-only"

import { isProduction } from "@/lib/env"

import type { PayoutProvider, PayoutState } from "../types"

/**
 * The development and test provider. Never offered in production. Tests
 * steer it through `globalThis.__mockPayout`: `create` is "processing"
 * (default), "paid", "failed" or "throw"; `status` is what a later status
 * check answers ("paid" by default).
 */

type MockBehavior = {
  create?: "processing" | "paid" | "failed" | "throw"
  status?: "processing" | "paid" | "failed"
}

function behavior(): MockBehavior {
  return (globalThis as { __mockPayout?: MockBehavior }).__mockPayout ?? {}
}

export const mockProvider: PayoutProvider = {
  id: "mock",
  label: "Mock payouts (development)",
  description: "Pretend payouts for local testing. Never shown in production.",
  isConfigured: () => !isProduction(),
  async onboard() {
    return { status: "active", label: "Mock payouts (development)" }
  },
  async createPayout(input): Promise<PayoutState> {
    const ref = `mock_${input.idempotencyKey}`
    switch (behavior().create) {
      case "throw":
        throw new Error("mock provider unavailable")
      case "failed":
        return { status: "failed", providerRef: ref, reason: "Mock failure" }
      case "paid":
        return { status: "paid", providerRef: ref, providerStatus: "PAID" }
      default:
        return {
          status: "processing",
          providerRef: ref,
          providerStatus: "SENT",
        }
    }
  },
  async getStatus(request): Promise<PayoutState> {
    const ref = request.providerRef ?? `mock_${request.idempotencyKey}`
    const status = behavior().status ?? "paid"
    if (status === "failed")
      return { status: "failed", providerRef: ref, reason: "Mock failure" }
    if (status === "processing")
      return { status: "processing", providerRef: ref, providerStatus: "SENT" }
    return { status: "paid", providerRef: ref, providerStatus: "PAID" }
  },
}
