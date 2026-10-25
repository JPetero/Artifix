import "server-only"

import { PROVIDER_IDS } from "@/generation/catalog/platforms"
import { isFeatureConfigured, isProduction } from "@/lib/env"
import { isProviderConfigured } from "@/lib/providers/config"

import { reconcile } from "./reconcile"

/**
 * Development only: there is no Vercel Cron locally, and without a public
 * URL there are no webhooks either (brief §3: "rely on the reconcile
 * poller"). So `next dev` runs the reconciler in-process:
 *
 * - webhooks off: every 3 s, re-fetching every run in flight (about the
 *   documented 2–10 s polling cadence), so local runs finish promptly;
 * - webhooks on (a tunnel, or the local mock): once a minute with the
 *   production thresholds, standing in for Vercel Cron.
 *
 * Started once per process from instrumentation.ts; never in production.
 */

const FAST_MS = 3000
const CRON_MS = 60_000

type PollerState = { started: boolean }
const globalState = globalThis as typeof globalThis & {
  __artifixDevPoller?: PollerState
}

export function startDevPoller(): void {
  if (isProduction()) return
  // Direct-provider runs need the reconciler too (resubmits, timeouts).
  if (
    !isFeatureConfigured("database") ||
    !(
      isFeatureConfigured("higgsfield") ||
      PROVIDER_IDS.some((provider) => isProviderConfigured(provider))
    )
  )
    return
  const state = (globalState.__artifixDevPoller ??= { started: false })
  if (state.started) return
  state.started = true
  const webhooks = isFeatureConfigured("webhooks")
  const every = webhooks ? CRON_MS : FAST_MS
  console.info(
    `[reconcile] development poller every ${every / 1000}s (${webhooks ? "webhooks on" : "no webhooks"})`
  )

  const tick = async () => {
    try {
      const summary = await reconcile(
        webhooks ? {} : { staleRunningMs: 0, recheckMs: FAST_MS - 500 }
      )
      const busy = Object.values(summary).some((count) => count > 0)
      if (busy) console.info("[reconcile]", summary)
    } catch (caught) {
      console.error("[reconcile] development poller failed", {
        name: caught instanceof Error ? caught.name : typeof caught,
      })
    } finally {
      setTimeout(() => void tick(), every).unref()
    }
  }
  setTimeout(() => void tick(), every).unref()
}
