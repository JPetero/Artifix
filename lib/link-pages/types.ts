import type { ActionResult } from "@/lib/studio/action-result"

import type { LinkPageButton } from "./validate"

/**
 * Link page shapes (decision 13.64) shared by the server actions, the
 * editor and the public page. Plain data only.
 */

/** A page as its owner (and the public page) sees it. */
export type LinkPageRecord = {
  id: string
  slug: string
  displayName: string
  bio: string
  avatarUrl: string | null
  buttons: LinkPageButton[]
  adult: boolean
  aiCharacter: boolean
  /** Disabled by staff: the public page answers 404 until they lift it. */
  disabled: boolean
  updatedAt: number
}

/** One picture the avatar picker offers: the owner's own image media. */
export type AvatarOption = {
  url: string
  source: "generation" | "upload"
  /** Alt text: the prompt's start or the file name. */
  label: string
}

export type LinkPagesResult = ActionResult<LinkPageRecord[]>
export type LinkPageResult = ActionResult<LinkPageRecord>
