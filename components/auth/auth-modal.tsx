"use client"

import { useState } from "react"

import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { BRAND_NAME } from "@/lib/brand"

import { AuthShowcase } from "./auth-showcase"
import { SignInForm } from "./sign-in-form"

/**
 * The sign-in modal (decision 6.7, ui-inventory §4.8): two panes at xl (story
 * carousel + form), 560 px wide at md, full screen below 768 px. One email
 * field and Continue, then "check your email" in the same column. The link
 * brings the user back to the page they were on.
 */
export function AuthModal({
  open,
  onOpenChange,
  reason,
  callbackUrl,
  onSent,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Why sign-in is needed, e.g. "Sign in to generate." */
  reason?: string
  /** Same-origin path the link returns to; defaults to the current page. */
  callbackUrl?: string
  /** Told the (normalised) address once a link was sent. */
  onSent?: (email: string) => void
}) {
  // Remount the form on every open (also a programmatic one) so a previous
  // "sent" state is gone.
  const [session, setSession] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setSession((n) => n + 1)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="md"
        className="flex-row gap-0 border border-white/[0.04] bg-background p-3 shadow-[inset_0_0_32px_rgba(0,0,0,0.2)] max-md:top-0 max-md:left-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:transform-none max-md:rounded-none md:h-[min(700px,calc(100dvh-4rem))] md:[--q-modal-width:560px] xl:h-[min(776px,calc(100dvh-4rem))] xl:[--q-modal-width:1120px]"
      >
        <AuthShowcase className="hidden w-1/2 shrink-0 xl:block" />
        <div className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
          <DialogCloseButton className="absolute top-2 right-2 z-10" />
          <div className="m-auto flex w-full max-w-[383px] flex-col px-4 py-12 md:px-0">
            <DialogTitle className="sr-only">
              Sign in to {BRAND_NAME}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {reason ?? "Sign in with a magic link sent to your email."}
            </DialogDescription>
            <SignInForm
              key={session}
              callbackUrl={callbackUrl}
              onSent={onSent}
              subtitle={
                reason ?? "Sign in or create your account with a magic link."
              }
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
