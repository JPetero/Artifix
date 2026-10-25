"use client"

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"

import {
  ACCEPT_ALL,
  choiceAllows,
  parseConsent,
  readConsentCookie,
  REJECT_NON_ESSENTIAL,
  writeConsent,
  type ConsentCategory,
  type ConsentChoice,
  type ConsentPreferences,
} from "@/lib/site/consent"

import { CookieBanner } from "./cookie-banner"
import { CookiePreferencesDialog } from "./cookie-preferences-dialog"

/**
 * Cookie consent for the whole site (brief §9, decision 6.13). Mounted once
 * in the root layout: it shows the cookie card until a choice is stored in
 * the `artifix_consent` cookie, owns the Preferences dialog, and exposes the
 * choice through `useConsent()`. Nothing optional loads yet; future
 * analytics must check `useConsent().hasConsent("analytics")` (or
 * `hasConsent` from lib/site/consent) before loading.
 */

export type ConsentContextValue = {
  /** The stored choice; null when none is stored (or before the cookie is read). */
  choice: ConsentChoice | null
  /** True once the cookie was read in the browser (false during SSR and hydration). */
  ready: boolean
  /** Whether `category` is allowed. Necessary is always allowed. */
  hasConsent: (category: ConsentCategory) => boolean
  acceptAll: () => void
  rejectNonEssential: () => void
  save: (preferences: ConsentPreferences) => void
  /** Opens the Preferences dialog (the footer's "Cookie settings"). */
  openPreferences: () => void
}

const CONSENT_EVENT = "artifix:consent"

const ConsentContext = createContext<ConsentContextValue | null>(null)

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CONSENT_EVENT, onChange)
  // Another tab may have chosen meanwhile.
  window.addEventListener("focus", onChange)
  return () => {
    window.removeEventListener(CONSENT_EVENT, onChange)
    window.removeEventListener("focus", onChange)
  }
}

function cookieSnapshot(): string {
  try {
    return readConsentCookie(document.cookie) ?? ""
  } catch {
    return ""
  }
}

/** During SSR and hydration the cookie is unknown: render no card. */
function serverSnapshot(): null {
  return null
}

export function ConsentProvider({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore(subscribe, cookieSnapshot, serverSnapshot)
  const ready = raw !== null
  const choice = useMemo(() => (raw ? parseConsent(raw) : null), [raw])
  const [preferencesOpen, setPreferencesOpen] = useState(false)

  const save = useCallback((preferences: ConsentPreferences) => {
    writeConsent(preferences)
    window.dispatchEvent(new Event(CONSENT_EVENT))
  }, [])

  const value = useMemo<ConsentContextValue>(
    () => ({
      choice,
      ready,
      hasConsent: (category) => choiceAllows(choice, category),
      acceptAll: () => save(ACCEPT_ALL),
      rejectNonEssential: () => save(REJECT_NON_ESSENTIAL),
      save,
      openPreferences: () => setPreferencesOpen(true),
    }),
    [choice, ready, save]
  )

  return (
    <ConsentContext.Provider value={value}>
      {children}
      {ready && !choice && !preferencesOpen ? (
        <CookieBanner
          onAcceptAll={value.acceptAll}
          onReject={value.rejectNonEssential}
          onPreferences={value.openPreferences}
        />
      ) : null}
      <CookiePreferencesDialog
        open={preferencesOpen}
        onOpenChange={setPreferencesOpen}
        choice={choice}
        onSave={(preferences) => {
          save(preferences)
          setPreferencesOpen(false)
        }}
      />
    </ConsentContext.Provider>
  )
}

export function useConsent(): ConsentContextValue {
  const value = useContext(ConsentContext)
  if (!value)
    throw new Error("useConsent must be used inside <ConsentProvider>.")
  return value
}
