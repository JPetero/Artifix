import "server-only"

import {
  isProviderId,
  platformOf,
  type ProviderId,
} from "@/generation/catalog/platforms"
import type { ModelEntry } from "@/generation/catalog/types"
import { getEnv } from "@/lib/env"
import { PROVIDER_FEATURES } from "@/lib/env-schema"

/**
 * Direct-provider settings (decision 13.33): one optional API key per
 * provider, read on the server only and sent by its adapter in the
 * provider's documented header. An unset (or invalid) key turns the
 * provider off: its models leave the pricing table, so the picker and the
 * server both treat them as unavailable, and its pages show the honest
 * state. Nothing here logs a key or puts one in a message.
 */

export type ProviderSettings = { baseUrl: string; apiKey: string }

const KEYS = {
  google: { key: "GOOGLE_API_KEY", base: "GOOGLE_API_BASE_URL" },
  openai: { key: "OPENAI_API_KEY", base: "OPENAI_API_BASE_URL" },
  elevenlabs: { key: "ELEVENLABS_API_KEY", base: "ELEVENLABS_API_BASE_URL" },
  byteplus: { key: "BYTEPLUS_API_KEY", base: "BYTEPLUS_API_BASE_URL" },
} as const satisfies Record<ProviderId, { key: string; base: string }>

export class ProviderConfigError extends Error {
  constructor(provider: ProviderId) {
    super(`${PROVIDER_FEATURES[provider].label} is not configured.`)
    this.name = "ProviderConfigError"
  }
}

/** True when the provider's API key is set and valid. */
export function isProviderConfigured(provider: ProviderId): boolean {
  const env = getEnv()
  return PROVIDER_FEATURES[provider].required.every(
    (key) => env[key] !== undefined && env[key] !== ""
  )
}

/**
 * True when the entry runs on a direct provider whose key is unset: such
 * models are hidden everywhere (pricing table, menus, pages). Higgsfield
 * models are never hidden here; their key is a production requirement.
 */
export function isModelHidden(entry: Pick<ModelEntry, "platform">): boolean {
  const platform = platformOf(entry)
  return isProviderId(platform) && !isProviderConfigured(platform)
}

/** The catalog without hidden direct-provider models (server-rendered lists). */
export function visibleModels<T extends Pick<ModelEntry, "platform">>(
  models: readonly T[]
): T[] {
  return models.filter((entry) => !isModelHidden(entry))
}

/** Base URL and key for one provider. Throws ProviderConfigError when unset. */
export function getProviderSettings(provider: ProviderId): ProviderSettings {
  if (!isProviderConfigured(provider)) throw new ProviderConfigError(provider)
  const env = getEnv()
  const names = KEYS[provider]
  return { baseUrl: env[names.base], apiKey: env[names.key] as string }
}
