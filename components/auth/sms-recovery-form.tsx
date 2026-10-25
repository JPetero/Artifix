"use client"

import { useState, useTransition } from "react"

import {
  cancelSmsResetAction,
  confirmRecoverySmsAction,
  sendRecoverySmsAction,
} from "@/lib/auth/two-factor-actions"

/**
 * "Lost your authenticator?" (decision 13.37): pick a recovery number
 * (masked), enter the SMS code, and the reset is scheduled 24 hours out.
 * Nothing here signs in.
 */

const INPUT =
  "h-11 w-full rounded-[10px] border border-white/10 bg-white/5 px-3 text-center font-mono text-lg tracking-[0.2em] outline-none focus-visible:ring-2 focus-visible:ring-ring"
const BUTTON =
  "inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-primary px-4 text-q-body-sm-semi-bold text-primary-foreground disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"

export function SmsRecoveryForm({
  phones,
}: {
  phones: { index: number; label: string }[]
}) {
  const [pending, start] = useTransition()
  const [index, setIndex] = useState(phones[0]?.index ?? 0)
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [scheduled, setScheduled] = useState<string | null>(null)

  if (scheduled)
    return (
      <p role="status" className="text-q-body-sm-regular">
        The reset is scheduled for {new Date(scheduled).toUTCString()}. Your
        email and every recovery number were told, with a link to cancel it.
        After that time, sign in again to add a new authenticator.
      </p>
    )

  return (
    <div className="flex w-full flex-col gap-3 text-left">
      {!sent ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            start(async () => {
              setError(null)
              const result = await sendRecoverySmsAction({ index })
              if (result.ok) setSent(true)
              else setError(result.error)
            })
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-q-caption-sm-regular text-q-text-secondary">
              Send a code to
            </legend>
            {phones.map((phone) => (
              <label
                key={phone.index}
                className="flex items-center gap-2 text-sm"
              >
                <input
                  type="radio"
                  name="phone"
                  className="size-4 accent-(--primary)"
                  checked={index === phone.index}
                  onChange={() => setIndex(phone.index)}
                />
                {phone.label}
              </label>
            ))}
          </fieldset>
          <button type="submit" className={BUTTON} disabled={pending}>
            {pending ? "Sending…" : "Send code"}
          </button>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            start(async () => {
              setError(null)
              const result = await confirmRecoverySmsAction({ code })
              if (result.ok) setScheduled(result.data.effectiveAt)
              else setError(result.error)
              setCode("")
            })
          }}
        >
          <label className="flex flex-col gap-1.5 text-q-caption-sm-regular text-q-text-secondary">
            SMS code
            <input
              className={INPUT}
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className={BUTTON}
            disabled={pending || code.trim().length < 4}
          >
            {pending ? "Checking…" : "Schedule the reset"}
          </button>
        </form>
      )}
      {error ? (
        <p role="alert" className="text-sm text-[#ff8a8a]">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function CancelResetButton({ token }: { token: string }) {
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  )
  if (message)
    return (
      <p
        role={message.ok ? "status" : "alert"}
        className="text-q-body-sm-regular"
      >
        {message.text}
      </p>
    )
  return (
    <button
      type="button"
      className={BUTTON}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await cancelSmsResetAction({ token })
          setMessage(
            result.ok
              ? {
                  ok: true,
                  text: "The reset was canceled. The authenticator stays.",
                }
              : { ok: false, text: result.error }
          )
        })
      }
    >
      {pending ? "Canceling…" : "Cancel the reset"}
    </button>
  )
}
