"use client"

import type { ReactNode } from "react"

import type { CardAction } from "./generation-card"
import { JustifiedGallery } from "./gallery/justified-gallery"
import type { TileDetail, TileSelection } from "./gallery/gallery-tile"
import type { GalleryItem } from "./gallery/gallery-types"
import type { ScreenEmptyStateContent } from "./screen-empty-state"

/**
 * UserGenerations — THE component for any browsable feed of the current user's
 * own generations. Everything the feed needs (virtualized justified gallery,
 * hover actions, the detail lightbox, generating/failed tiles, density control,
 * infinite scroll) lives inside; screens render this, never the gallery folder.
 */
export interface UserGenerationsProps {
  items: GalleryItem[]
  title?: ReactNode
  emptyState: ScreenEmptyStateContent
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void | Promise<unknown>
  onDelete?: (item: GalleryItem) => void
  /** Replaces the default hover rail (≤3 visible, rest in ⋯); failed tiles get it too. */
  tileActions?: (item: GalleryItem) => CardAction[]
  /** Lightbox rows and footer per ready tile. */
  tileDetail?: (item: GalleryItem) => TileDetail
  /** Status pill of a generating tile (default "Generating"). */
  generatingLabel?: (item: GalleryItem) => ReactNode
  /**
   * Multi-select mode (Assets bulk actions): ready and failed tiles show a
   * check and toggle their generation (`runId`) instead of opening.
   */
  selection?: TileSelection
}

export type { TileDetail, TileSelection }

export function UserGenerations(props: UserGenerationsProps) {
  return <JustifiedGallery grouped={false} {...props} />
}
