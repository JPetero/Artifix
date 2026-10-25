"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { signOutAction } from "@/lib/auth/actions"
import {
  confirmTwoFactorSetup,
  redeemBootstrapCode,
  regenerateRecoveryCodesAction,
  resetTwoFactorAction,
  verifyTwoFactorCode,
} from "@/lib/auth/two-factor-actions"

/**
 * The two-factor forms (decision 13.37): the sign-in code, the setup steps
 * (bootstrap code, first authenticator code, recovery codes shown once)
 * and the admin's management actions.
 */

type Kind = "verify" | "bootstrap" | "confirm" | "regenerate" | "reset"

const INPUT =
  "h-11 w-full rounded-[10px] border border-white/10 bg-white/5 px-3 text-center font-mono text-lg tracking-[0.2em] outline-none focus-visible:ring-2 focus-visible:ring-ring"
const BUTTON =
  "inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-primary px-4 text-q-body-sm-semi-bold text-primary-foreground disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

const LABELS: Record<Kind, { field: string; submit: string }> = {
  verify: { field: "Authentication code", submit: "Verify" },
  bootstrap: { field: "Setup code", submit: "Continue" },
  confirm: { field: "Code from your app", submit: "Turn on two-factor" },
  regenerate: { field: "Current code", submit: "New recovery codes" },
  reset: { field: "Current code", submit: "Remove the authenticator" },
}

export function TwoFactorCodeForm({
  kind,
  next = "/",
}: {
  kind: Kind
  next?: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    start(async () => {
      setError(null)
      const input = { code }
      if (kind === "verify") {
        const result = await verifyTwoFactorCode(input)
        // A full load: the session changed, so every server read starts over.
        if (result.ok) window.location.assign(next)
        else setError(result.error)
      } else if (kind === "bootstrap") {
        const result = await redeemBootstrapCode(input)
        if (result.ok) router.refresh()
        else setError(result.error)
      } else if (kind === "reset") {
        const result = await resetTwoFactorAction(input)
        // A full load after every session was revoked.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (result.ok) window.location.assign("/login")
        else setError(result.error)
      } else {
        const result =
          kind === "confirm"
            ? await confirmTwoFactorSetup(input)
            : await regenerateRecoveryCodesAction(input)
        if (result.ok) setCodes(result.data.recoveryCodes)
        else setError(result.error)
      }
      setCode("")
    })
  }

  if (codes)
    return (
      <div className="flex flex-col gap-4" role="status">
        <p className="text-q-body-sm-regular">
          Save these recovery codes somewhere safe. Each works once in place of
          a code from your app. They are shown only now.
        </p>
        <ul
          aria-label="Recovery codes"
          className="grid grid-cols-2 gap-2 rounded-[10px] border border-white/10 bg-white/5 p-3 font-mono text-sm"
        >
          {codes.map((value) => (
            <li key={value}>{value}</li>
          ))}
        </ul>
        {kind === "confirm" ? (
          <a className={BUTTON} href={next}>
            Continue
          </a>
        ) : null}
      </div>
    )

  const labels = LABELS[kind]
  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-left text-q-caption-sm-regular text-q-text-secondary">
        {labels.field}
        <input
          className={INPUT}
          autoComplete="one-time-code"
          inputMode={kind === "bootstrap" ? "text" : "numeric"}
          autoFocus
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </label>
      <button
        type="submit"
        className={BUTTON}
        disabled={pending || code.trim().length < 6}
      >
        {pending ? "Checking…" : labels.submit}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </form>
  )
}

/** Signs this pending session out, for another account or a new link. */
export function TwoFactorSignOut() {
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      className="text-q-caption-sm-regular text-q-text-secondary underline-offset-4 hover:underline"
      onClick={() =>
        start(async () => {
          await signOutAction()
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/login")
        })
      }
    >
      Sign out
    </button>
  )
}
