/* eslint-disable @next/next/no-img-element */
import {
  AudioLines,
  Clapperboard,
  Compass,
  Film,
  Gem,
  Image as ImageIcon,
  LayoutGrid,
  Megaphone,
  Move,
  Palette,
  ScanFace,
  Shapes,
  SquarePen,
  Users,
  WandSparkles,
  Zap,
  UsersRound,
  type LucideIcon,
} from "lucide-react"

import type { NavIconName, NavMenuIcon } from "@/lib/site/nav-menus"
import type { NavItemId } from "@/lib/site/nav"
import { cn } from "@/lib/utils"

/** lucide glyphs for the serializable icon names in lib/site/nav-menus.ts. */
const GLYPHS: Record<NavIconName, LucideIcon> = {
  image: ImageIcon,
  "image-edit": SquarePen,
  video: Clapperboard,
  "video-edit": Film,
  motion: Move,
  effects: WandSparkles,
  portrait: ScanFace,
  cinematic: Clapperboard,
  marketing: Megaphone,
  character: Users,
  design: Palette,
  fast: Zap,
  general: Shapes,
}

/** Mobile-sheet icons for the top-level items. */
export const NAV_ITEM_ICONS: Record<NavItemId, LucideIcon> = {
  explore: Compass,
  image: ImageIcon,
  video: Clapperboard,
  audio: AudioLines,
  effects: WandSparkles,
  studios: LayoutGrid,
  cast: UsersRound,
  community: Users,
  pricing: Gem,
}

/** A model's provider icon (third-party marks are fine next to model names, brief §1d) or a glyph. */
export function MenuIcon({
  icon,
  className,
}: {
  icon: NavMenuIcon
  className?: string
}) {
  if (icon.kind === "model")
    return (
      <img
        src={icon.src}
        alt=""
        aria-hidden
        width={24}
        height={24}
        loading="lazy"
        // The SVGs draw in currentColor, which an <img> resolves to black.
        className={cn("size-6 object-contain brightness-0 invert", className)}
      />
    )
  const Glyph = GLYPHS[icon.name]
  return <Glyph aria-hidden className={cn("size-6", className)} />
}
