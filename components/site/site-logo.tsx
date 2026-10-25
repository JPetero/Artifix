import Link from "next/link"

import { BRAND_NAME } from "@/lib/brand"
import { cn } from "@/lib/utils"

/**
 * The Artifix mark: a cerulean-to-violet tile with a bold "A" whose crossbar
 * is a generation spark, plus a small white spark. Same art as app/icon.svg
 * and public/brand/artifix-logo.svg (the Discord icon is its 512 px PNG).
 * Every instance defines the same gradient, so a shared id is harmless.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden
      className={cn("shrink-0", className)}
      focusable="false"
    >
      <defs>
        <linearGradient id="artifix-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1DACD6" />
          <stop offset="1" stopColor="#7B5CF5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#artifix-mark)" />
      <path
        d="M17 51 32 14 47 51"
        fill="none"
        stroke="#0E1014"
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        fill="#0E1014"
        d="M32 29c1 6 2 7.5 9 9-7 1.5-8 3-9 9-1-6-2-7.5-9-9 7-1.5 8-3 9-9z"
      />
      <path
        fill="#fff"
        d="M50 8c.5 3 1 3.6 4 4-3 .4-3.5 1-4 4-.5-3-1-3.6-4-4 3-.4 3.5-1 4-4z"
      />
    </svg>
  )
}

/** Mark + wordmark, linking home. `size` follows the header density. */
export function SiteLogo({
  size = "md",
  wordmark = "always",
  className,
}: {
  size?: "sm" | "md"
  /** "always", "never", or only below 768px / at ≥1024px. */
  wordmark?: "always" | "never" | "mobile" | "wide"
  className?: string
}) {
  return (
    <Link
      href="/"
      aria-label={`${BRAND_NAME} home`}
      className={cn(
        "inline-flex shrink-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--page-bg)",
        className
      )}
    >
      <BrandMark
        className={cn(size === "sm" ? "size-6 md:size-5" : "size-8")}
      />
      {wordmark === "never" ? null : (
        <span
          aria-hidden
          className={cn(
            "font-heading leading-none font-bold tracking-[-0.03em] text-foreground",
            size === "sm" ? "text-[17px] md:text-[15px]" : "text-[19px]",
            wordmark === "mobile" && "md:hidden",
            wordmark === "wide" && "max-md:inline md:hidden lg:inline"
          )}
        >
          {BRAND_NAME}
        </span>
      )}
    </Link>
  )
}
