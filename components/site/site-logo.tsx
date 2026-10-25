import Link from "next/link"

import { BRAND_NAME } from "@/lib/brand"
import { cn } from "@/lib/utils"

/**
 * The placeholder brand mark (decision 13.20): the cerulean tile with the
 * dark "A" from app/icon.svg. Replace with the owner's logo when it arrives.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden
      className={cn("shrink-0", className)}
      focusable="false"
    >
      <rect width="64" height="64" rx="14" fill="#1DACD6" />
      <path
        fill="#131416"
        fillRule="evenodd"
        d="M27 13h10l14 38h-9l-3-8H25l-3 8h-9zM28 35h8l-4-11.2z"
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
