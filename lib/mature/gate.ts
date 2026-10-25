/**
 * The settings mature content unlocks (decision 13.31). Client-safe.
 *
 * Higgsfield moderates every request and blocks disallowed content (status
 * `nsfw`, refunded); we never try to get around that. The only documented
 * control is Marketing Studio Image's `moderation` ("auto" | "low", default
 * "auto", docs/higgsfield-model-schemas.json), and GPT Image's identical
 * one (docs/provider-model-schemas.json). Only an eligible user who
 * opted in may send "low" ("Relaxed"); for everyone else it stays hidden
 * and "auto" ("Standard"), the server refuses "low", and a run made with
 * "low" can never be published to Community.
 */

export type MatureSetting = {
  modelId: string
  /** The catalog setting key. */
  key: string
  /** The value everyone gets. */
  standard: string
  /** The value only mature-enabled users may send. */
  relaxed: string
}

export const MATURE_SETTINGS: readonly MatureSetting[] = [
  {
    modelId: "marketing-studio-image",
    key: "moderation",
    standard: "auto",
    relaxed: "low",
  },
  // OpenAI documents the same control for GPT Image (`moderation`: "low"
  // for less restrictive filtering, "auto" by default; decision 13.33).
  {
    modelId: "gpt-image-2",
    key: "moderation",
    standard: "auto",
    relaxed: "low",
  },
  // GPT Image 2.5 documents the same control (decision 13.36).
  {
    modelId: "gpt-image-2.5",
    key: "moderation",
    standard: "auto",
    relaxed: "low",
  },
]

export const MATURE_MESSAGES = {
  notAllowed:
    "Relaxed moderation isn't turned on for your account. Set Moderation back to Standard.",
  publish:
    "Generations made with relaxed moderation can't be published to Community.",
  signIn: "Sign in to change content settings.",
  notEligible: "Mature content isn't available for your account.",
} as const

/** The gated settings of one model. */
export function matureSettingsFor(modelId: string): readonly MatureSetting[] {
  return MATURE_SETTINGS.filter((setting) => setting.modelId === modelId)
}

/** True when these settings use a relaxed (mature-only) value. */
export function usesRelaxedModeration(
  modelId: string,
  settings: Readonly<Record<string, unknown>> | undefined
): boolean {
  if (!settings) return false
  return matureSettingsFor(modelId).some(
    (setting) => String(settings[setting.key]) === setting.relaxed
  )
}
