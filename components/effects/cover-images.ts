/**
 * Our own cover art (public/effect-covers), reused as the preview images of
 * empty states. ScreenEmptyState swaps each one for its `empty.<n>`
 * showcase slot once `pnpm media:showcase` has filled it (decision 13.34).
 */
export const COVER_IMAGES = [
  "/effect-covers/cinematic.svg",
  "/effect-covers/camera-moves.svg",
  "/effect-covers/product.svg",
] as const
