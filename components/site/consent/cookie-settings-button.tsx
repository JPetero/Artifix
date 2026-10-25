"use client"

import type { ComponentProps } from "react"

import { useConsent } from "./consent-provider"

/** Reopens the cookie Preferences dialog (footer "Cookie settings", decision 6.13). */
export function CookieSettingsButton({
  children = "Cookie settings",
  onClick,
  ...props
}: Omit<ComponentProps<"button">, "type">) {
  const { openPreferences } = useConsent()
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => {
        onClick?.(event)
        openPreferences()
      }}
      {...props}
    >
      {children}
    </button>
  )
}
