"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { FIELD, PILL, PRIMARY } from "@/components/admin/admin-ui"
import { Input } from "@/components/ui/input"
import {
  adminCreateAffiliateCode,
  adminReassignAffiliateCode,
  adminRejectPayout,
} from "@/lib/affiliates/admin-actions"
import { CODE_RULE, normalizeCode } from "@/lib/affiliates/format"

/** Admin forms for /admin/affiliates and /admin/payouts (decision 13.30). */

function Message({
  message,
}: {
  message: { tone: "ok" | "error"; text: string } | null
}) {
  if (!message) return null
  return (
    <span
      role={message.tone === "error" ? "alert" : "status"}
      className={
        message.tone === "error"
          ? "text-xs leading-4 text-[#ff8a8a]"
          : "text-xs leading-4 text-[#5fd39a]"
      }
    >
      {message.text}
    </span>
  )
}

export function CreateCodeForm() {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [code, setCode] = useState("")
  const [email, setEmail] = useState("")
  const [max, setMax] = useState("")
  const [note, setNote] = useState("")
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)
  const valid =
    CODE_RULE.test(normalizeCode(code)) &&
    email.includes("@") &&
    (max === "" || /^\d+$/.test(max))

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid) return
        start(async () => {
          setMessage(null)
          const result = await adminCreateAffiliateCode({
            code,
            affiliateEmail: email,
            ...(max ? { maxRedemptions: Number(max) } : {}),
            ...(note.trim() ? { note } : {}),
          }).catch(() => null)
          if (!result) return setMessage({ tone: "error", text: "Try again." })
          if (!result.ok)
            return setMessage({ tone: "error", text: result.error })
          setMessage({
            tone: "ok",
            text:
              result.data.stripeSync === "synced"
                ? `${result.data.code} created and synced to Stripe.`
                : `${result.data.code} created. Stripe sync is ${result.data.stripeSync}; it retries automatically.`,
          })
          setCode("")
          setEmail("")
          setMax("")
          setNote("")
          router.refresh()
        })
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Code
          <Input
            required
            maxLength={24}
            autoCapitalize="characters"
            placeholder="ALICE10"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Affiliate&apos;s account email
          <Input
            required
            type="email"
            placeholder="affiliate@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Max customers (optional)
          <Input
            inputMode="numeric"
            placeholder="No limit"
            value={max}
            onChange={(event) => setMax(event.target.value.trim())}
          />
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Note (optional)
          <Input
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={PRIMARY} disabled={!valid || pending}>
          {pending ? "Creating…" : "Create code"}
        </button>
        <span className="text-xs leading-4 text-muted-foreground">
          10% off for buyers, 10% commission, 12 months from the first payment.
          4–24 letters, digits or hyphens.
        </span>
        <Message message={message} />
      </div>
    </form>
  )
}

export function ReassignCodeForm({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)
  if (!open)
    return (
      <button type="button" className={PILL} onClick={() => setOpen(true)}>
        Reassign
      </button>
    )
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        start(async () => {
          setMessage(null)
          const result = await adminReassignAffiliateCode({ id, email }).catch(
            () => null
          )
          if (!result) return setMessage({ tone: "error", text: "Try again." })
          if (!result.ok)
            return setMessage({ tone: "error", text: result.error })
          setOpen(false)
          router.refresh()
        })
      }}
    >
      <input
        className={FIELD}
        type="email"
        required
        aria-label="New affiliate's email"
        placeholder="new@example.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <button type="submit" className={PILL} disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      <button type="button" className={PILL} onClick={() => setOpen(false)}>
        Cancel
      </button>
      <Message message={message} />
    </form>
  )
}

export function RejectPayoutForm({ id }: { id: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  if (!open)
    return (
      <button type="button" className={PILL} onClick={() => setOpen(true)}>
        Decline
      </button>
    )
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        start(async () => {
          setError(null)
          const result = await adminRejectPayout({ id, note }).catch(() => null)
          if (!result) return setError("Try again.")
          if (!result.ok) return setError(result.error)
          setOpen(false)
          router.refresh()
        })
      }}
    >
      <input
        className={FIELD}
        required
        maxLength={300}
        aria-label="Reason shown to the affiliate"
        placeholder="Reason (shown to the affiliate)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <button type="submit" className={PILL} disabled={pending || !note.trim()}>
        {pending ? "Declining…" : "Decline"}
      </button>
      <button type="button" className={PILL} onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error ? (
        <span role="alert" className="text-xs leading-4 text-[#ff8a8a]">
          {error}
        </span>
      ) : null}
    </form>
  )
}
