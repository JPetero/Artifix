import type { GenerationDocument, ReportReason } from "@/lib/db/schemas"
import {
  MATURE_MESSAGES,
  MATURE_SETTINGS,
  usesRelaxedModeration,
} from "@/lib/mature/gate"

/**
 * Publishing rules (brief §10, decision 6.14). Pure, so the actions, the
 * public reads and the tests share one definition:
 *
 * - only the owner's own, completed, non-deleted generations;
 * - never `nsfw`, `failed` or `canceled` runs, nor runs still in flight;
 * - every output must be copied to our storage (an `r2Key`, not given up):
 *   Higgsfield URLs expire, and the public page must keep working;
 * - images and videos only in v1 (the feed has no audio tile);
 * - never a run made with relaxed moderation (decision 13.31).
 */

export const COMMUNITY_MESSAGES = {
  notFound: "Generation not found.",
  signInPublish: "Sign in to publish to Community.",
  signInReport: "Sign in to report a generation.",
  blocked: "Generations blocked by the content filter can't be published.",
  notFinished: "Only finished generations can be published.",
  running: "This generation is still running. Publish it once it finishes.",
  saving: "This generation is still being saved. Try again in a moment.",
  noMedia: "This generation has no media to publish.",
  unavailable:
    "Some of this generation's media is no longer available, so it can't be published.",
  audio: "Audio can't be published to Community yet.",
  relaxed: MATURE_MESSAGES.publish,
  ownReport: "You can't report your own generation.",
  publishLimit: "Too many publish changes. Wait a minute and try again.",
  reportLimit: "You've sent a lot of reports. Try again later.",
} as const

type PublishFields = Pick<
  GenerationDocument,
  "status" | "outputs" | "deletedAt" | "copyPending" | "surface"
> &
  Partial<Pick<GenerationDocument, "modelId" | "settings">>

/** Why this generation can't be published, or null when it can. */
export function publishBlocker(doc: PublishFields): string | null {
  if (doc.deletedAt) return COMMUNITY_MESSAGES.notFound
  switch (doc.status) {
    case "completed":
      break
    case "nsfw":
      return COMMUNITY_MESSAGES.blocked
    case "failed":
    case "canceled":
      return COMMUNITY_MESSAGES.notFinished
    default:
      return COMMUNITY_MESSAGES.running
  }
  if (doc.surface === "audio") return COMMUNITY_MESSAGES.audio
  if (doc.modelId && usesRelaxedModeration(doc.modelId, doc.settings))
    return COMMUNITY_MESSAGES.relaxed
  if (doc.copyPending) return COMMUNITY_MESSAGES.saving
  if (doc.outputs.length === 0) return COMMUNITY_MESSAGES.noMedia
  if (doc.outputs.some((output) => output.unavailable))
    return COMMUNITY_MESSAGES.unavailable
  if (doc.outputs.some((output) => !output.r2Key))
    return COMMUNITY_MESSAGES.saving
  if (
    doc.outputs.some(
      (output) => output.kind !== "image" && output.kind !== "video"
    )
  )
    return COMMUNITY_MESSAGES.audio
  return null
}

export function isPublishable(doc: PublishFields): boolean {
  return publishBlocker(doc) === null
}

/**
 * The MongoDB filter every public read adds: published, still completed,
 * not deleted, images and videos only. `publishBlocker` is checked again on
 * each document (outputs copied), so this is the index-friendly half.
 */
export function publicFilter() {
  return {
    isPublic: true,
    status: "completed",
    deletedAt: { $exists: false },
    publishedAt: { $exists: true },
    surface: { $in: ["image", "video"] },
    // Never a relaxed-moderation run, even one published before the rule.
    $nor: MATURE_SETTINGS.map((setting) => ({
      modelId: setting.modelId,
      [`settings.${setting.key}`]: setting.relaxed,
    })),
  } as const
}

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  sexual: "Sexual or explicit content",
  violence: "Violence or gore",
  hate: "Hate or harassment of a group",
  harassment: "Targets a real person",
  "minor-safety": "Involves a minor",
  copyright: "Copyright or trademark",
  spam: "Spam or misleading",
  other: "Something else",
}
