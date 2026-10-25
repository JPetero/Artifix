"use client"

import { useId, useState } from "react"
import Link from "next/link"

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import {
  ACCEPT_ALL,
  CONSENT_CATEGORY_INFO,
  REJECT_NON_ESSENTIAL,
  type ConsentChoice,
  type ConsentPreferences,
  type OptionalConsentCategory,
} from "@/lib/site/consent"
import { cn } from "@/lib/utils"

import { CONSENT_CHOICE } from "./cookie-banner"

/**
 * Cookie preferences (ui-inventory §3.5): one card per category with a
 * switch, Necessary locked on, the optional ones off unless chosen. The
 * footer's "Cookie settings" opens it directly.
 */
export function CookiePreferencesDialog({
  open,
  onOpenChange,
  choice,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  choice: ConsentChoice | null
  onSave: (preferences: ConsentPreferences) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        {open ? (
          <PreferencesForm
            initial={{
              analytics: choice?.analytics ?? false,
              marketing: choice?.marketing ?? false,
            }}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function PreferencesForm({
  initial,
  onSave,
}: {
  initial: ConsentPreferences
  onSave: (preferences: ConsentPreferences) => void
}) {
  const [draft, setDraft] = useState<ConsentPreferences>(initial)
  const baseId = useId()
  return (
    <>
      <DialogHeader>
        <DialogTitle>Cookie preferences</DialogTitle>
        <DialogDescription>
          Choose which optional cookies we may use. You can change this any time
          from Cookie settings in the footer. Details are in the{" "}
          <Link
            href="/legal/privacy"
            className="text-foreground underline underline-offset-2"
          >
            Privacy Policy
          </Link>
          .
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <ul className="flex flex-col gap-2">
          {CONSENT_CATEGORY_INFO.map((category) => {
            const titleId = `${baseId}-${category.id}-title`
            const descriptionId = `${baseId}-${category.id}-description`
            const locked = category.locked === true
            const checked = locked
              ? true
              : draft[category.id as OptionalConsentCategory]
            return (
              <li
                key={category.id}
                className="flex items-start gap-3 rounded-2xl border border-(--hairline) bg-white/[0.03] p-4"
              >
                <Switch
                  aria-labelledby={titleId}
                  aria-describedby={descriptionId}
                  checked={checked}
                  disabled={locked}
                  onCheckedChange={(next) =>
                    setDraft((current) => ({
                      ...current,
                      [category.id]: next,
                    }))
                  }
                  className="mt-0.5"
                />
                <div className="flex min-w-0 flex-col gap-1">
                  <span
                    id={titleId}
                    className="text-base leading-6 font-semibold text-foreground"
                  >
                    {category.title}
                    {locked ? (
                      <span className="ml-2 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] leading-[14px] font-medium text-q-text-secondary">
                        Always on
                      </span>
                    ) : null}
                  </span>
                  <p
                    id={descriptionId}
                    className="text-sm leading-5 font-normal text-q-text-secondary"
                  >
                    {category.description}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      </DialogBody>
      <DialogFooter full>
        <div className="grid w-full grid-cols-1 gap-2 p-1 sm:grid-cols-3">
          <button
            type="button"
            className={CONSENT_CHOICE}
            onClick={() => onSave(REJECT_NON_ESSENTIAL)}
          >
            Reject non-essential
          </button>
          <button
            type="button"
            className={CONSENT_CHOICE}
            onClick={() => onSave(ACCEPT_ALL)}
          >
            Accept all
          </button>
          <button
            type="button"
            className={cn(
              CONSENT_CHOICE,
              "bg-foreground text-background hover:bg-foreground/90"
            )}
            onClick={() => onSave(draft)}
          >
            Save choices
          </button>
        </div>
      </DialogFooter>
    </>
  )
}
