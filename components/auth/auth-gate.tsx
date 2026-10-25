"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import { signOutAction } from "@/lib/auth/actions"

import { AuthModal } from "./auth-modal"
import {
  clearPendingResume,
  discardPendingResume,
  newResumeNonce,
  RESUME_PARAM,
  savePendingResume,
  stampPendingResume,
  takePendingResume,
  withResumeParam,
  type PendingResume,
  type ResumeKind,
} from "./pending-resume"

/**
 * AuthGateProvider + useAuthGate (brief §5, decisions 6.7, 8.7). Signed-out
 * users can browse and fill the dock; Generate, Upload and New project call
 * `requireAuth`, which opens the sign-in modal instead of reaching the
 * server. The pending action and dock state are saved for the studio to
 * resume after sign-in through `useAuthResume`, tied to that sign-in attempt
 * and that account (see pending-resume.ts).
 */

export {
  clearPendingResume,
  savePendingResume,
  type PendingResume,
  type ResumeKind,
} from "./pending-resume"

/** What the client may know about the signed-in user (from the server). */
export type Viewer = {
  id: string
  email: string
  role: "user" | "admin" | "support"
}

type AuthGateValue = {
  viewer: Viewer | null
  signedIn: boolean
  /** Opens the sign-in modal; `reason` is shown under the title. */
  openSignIn: (reason?: string) => void
  /**
   * Runs `action` when signed in and returns true. Signed out, it saves
   * `resume` (if any), opens the modal and returns false.
   */
  requireAuth: (
    action: () => void,
    resume?: { kind: ResumeKind; state: unknown; reason?: string }
  ) => boolean
  /**
   * Signs out, drops any pending resume, and reloads the home page so no
   * library state of the previous account stays in memory.
   */
  signOut: () => Promise<void>
}

const REASONS: Record<ResumeKind, string> = {
  generate: "Sign in to generate. Your prompt and settings are kept.",
  upload: "Sign in to upload references.",
  project: "Sign in to create projects.",
}

const AuthGateContext = createContext<AuthGateValue | null>(null)

function currentPath(): string {
  return `${window.location.pathname}${window.location.search}`
}

/** The resume the open modal belongs to, if any. */
type ModalResume = { nonce: string; callbackUrl: string }

export function AuthGateProvider({
  viewer,
  children,
}: {
  viewer: Viewer | null
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<string | undefined>()
  const [modalResume, setModalResume] = useState<ModalResume | null>(null)
  // Whether a link was sent in this modal session (the resume is kept).
  const linkSent = useRef(false)

  const showModal = useCallback(
    (why: string | undefined, resume: ModalResume | null) => {
      linkSent.current = false
      setReason(why)
      setModalResume(resume)
      setOpen(true)
    },
    []
  )

  const openSignIn = useCallback(
    (why?: string) => showModal(why, null),
    [showModal]
  )

  const requireAuth = useCallback<AuthGateValue["requireAuth"]>(
    (action, resume) => {
      if (viewer) {
        action()
        return true
      }
      let pending: ModalResume | null = null
      if (resume) {
        const path = currentPath()
        const nonce = newResumeNonce()
        savePendingResume({
          kind: resume.kind,
          state: resume.state,
          path,
          createdAt: Date.now(),
          nonce,
        })
        pending = { nonce, callbackUrl: withResumeParam(path, nonce) }
      }
      showModal(
        resume?.reason ?? (resume ? REASONS[resume.kind] : undefined),
        pending
      )
      return false
    },
    [showModal, viewer]
  )

  const onOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next)
      // Closed without sending a link: the saved action is abandoned.
      if (!next && modalResume && !linkSent.current)
        discardPendingResume(modalResume.nonce)
    },
    [modalResume]
  )

  const onSent = useCallback(
    (email: string) => {
      linkSent.current = true
      if (modalResume) stampPendingResume(modalResume.nonce, email)
    },
    [modalResume]
  )

  const signOut = useCallback(async () => {
    clearPendingResume()
    await signOutAction()
    // A full load, not a soft navigation: the studio's stores (projects,
    // uploads, runs) start empty for whoever uses the browser next.
    window.location.replace("/")
  }, [])

  const value = useMemo<AuthGateValue>(
    () => ({
      viewer,
      signedIn: viewer !== null,
      openSignIn,
      requireAuth,
      signOut,
    }),
    [openSignIn, requireAuth, signOut, viewer]
  )

  return (
    <AuthGateContext.Provider value={value}>
      {children}
      {viewer ? null : (
        <AuthModal
          open={open}
          onOpenChange={onOpenChange}
          reason={reason}
          callbackUrl={modalResume?.callbackUrl}
          onSent={onSent}
        />
      )}
    </AuthGateContext.Provider>
  )
}

export function useAuthGate(): AuthGateValue {
  const value = useContext(AuthGateContext)
  if (!value)
    throw new Error("useAuthGate must be used inside <AuthGateProvider>.")
  return value
}

/**
 * Calls `onResume` once after mount when the user is signed in, the URL
 * carries the `resume` nonce of a magic link sent from the modal, and the
 * pending entry for that nonce was sent to this viewer's email. The nonce is
 * removed from the URL and the entry from storage, so a reload, another tab
 * or another account never runs it again.
 */
export function useAuthResume(onResume: (pending: PendingResume) => void) {
  const { viewer } = useAuthGate()
  const email = viewer?.email ?? null
  const handler = useRef(onResume)
  useEffect(() => {
    handler.current = onResume
  })
  useEffect(() => {
    if (!email) return
    const url = new URL(window.location.href)
    const nonce = url.searchParams.get(RESUME_PARAM)
    if (nonce === null) return
    url.searchParams.delete(RESUME_PARAM)
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    )
    const pending = takePendingResume({
      nonce,
      email,
      pathname: url.pathname,
    })
    if (pending) handler.current(pending)
  }, [email])
}
