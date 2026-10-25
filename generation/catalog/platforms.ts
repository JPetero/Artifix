/**
 * Which API serves a catalog entry (decision 13.33). Client-safe: the
 * picker, pricing and the server all read it. `higgsfield` is the default;
 * the others are direct providers with their own server-side adapters
 * (lib/providers/*) and their own optional API keys.
 *
 * This is not `CatalogEntry.provider`, which names who makes the model
 * ("Google", "OpenAI") for grouping and icons.
 */

export const PLATFORMS = [
  "higgsfield",
  "google",
  "openai",
  "elevenlabs",
  "byteplus",
] as const
export type PlatformId = (typeof PLATFORMS)[number]

/** The direct providers (everything but Higgsfield). */
export const PROVIDER_IDS = [
  "google",
  "openai",
  "elevenlabs",
  "byteplus",
] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]

export function isProviderId(value: unknown): value is ProviderId {
  return (PROVIDER_IDS as readonly unknown[]).includes(value)
}

/** The platform of an entry (Higgsfield when the entry names none). */
export function platformOf(entry: { platform?: PlatformId }): PlatformId {
  return entry.platform ?? "higgsfield"
}

/**
 * The provider a catalog workflow path belongs to: direct-provider paths
 * start with the provider id (`google/…`, `openai/…`, `elevenlabs/…`, `byteplus/…`,
 * docs/provider-model-schemas.json). Null for Higgsfield paths.
 */
export function providerOfPath(path: string): ProviderId | null {
  const head = path.split("/", 1)[0]
  return isProviderId(head) ? head : null
}
