"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { Input } from "@/components/ui/input"
import { adjustUserCredits } from "@/lib/admin/actions"
import { MAX_ADJUSTMENT } from "@/lib/admin/inputs"
import { BUCKET_LABELS } from "@/lib/billing/ledger-labels"
import { CREDIT_BUCKETS, type CreditBucket } from "@/lib/db/schemas"

import { FIELD, PRIMARY, TEXTAREA } from "./admin-ui"

/**
 * Adjust credits (brief §9 /admin): one `admin_adjust` ledger entry with a
 * required note. `refId` is generated when the page renders, so a double
 * submit (or a retry after a lost answer) applies once; after a success
 * the page refreshes, which hands the form a new refId for the next one.
 */
export function AdjustCreditsForm({
  userId,
  refId,
  balances,
}: {
  userId: string
  refId: string
  balances: Record<CreditBucket, number>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [bucket, setBucket] = useState<CreditBucket>("topup")
  const [direction, setDirection] = useState<"add" | "remove">("add")
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)

  const value = Number(amount)
  const valid =
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_ADJUSTMENT &&
    note.trim().length > 0

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!valid) return
    start(async () => {
      setMessage(null)
      const result = await adjustUserCredits({
        userId,
        bucket,
        delta: direction === "add" ? value : -value,
        note,
        refId,
      })
      if (!result.ok) {
        setMessage({ tone: "error", text: result.error })
        return
      }
      setMessage({
        tone: "ok",
        text: result.data.created
          ? `Done. ${BUCKET_LABELS[bucket]} now ${result.data.balanceAfter}.`
          : "Already applied: this form was submitted before.",
      })
      if (result.data.created) {
        setAmount("")
        setNote("")
      }
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Bucket
          <select
            className={FIELD}
            value={bucket}
            onChange={(event) => setBucket(event.target.value as CreditBucket)}
          >
            {CREDIT_BUCKETS.map((item) => (
              <option key={item} value={item}>
                {BUCKET_LABELS[item]} ({balances[item]})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Change
          <select
            className={FIELD}
            value={direction}
            onChange={(event) =>
              setDirection(event.target.value === "remove" ? "remove" : "add")
            }
          >
            <option value="add">Add credits</option>
            <option value="remove">Remove credits</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Amount
          <Input
            inputMode="numeric"
            pattern="[0-9]*"
            required
            value={amount}
            placeholder="100"
            onChange={(event) => setAmount(event.target.value.trim())}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
        Note (required, stored on the ledger entry)
        <textarea
          className={TEXTAREA}
          required
          maxLength={500}
          rows={2}
          value={note}
          placeholder="Goodwill credit for the failed render on Oct 24"
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={PRIMARY} disabled={!valid || pending}>
          {pending
            ? "Applying…"
            : `${direction === "add" ? "Add" : "Remove"} credits`}
        </button>
        {message ? (
          <span
            role={message.tone === "error" ? "alert" : "status"}
            className={
              message.tone === "error"
                ? "text-sm leading-5 text-[#ff8a8a]"
                : "text-sm leading-5 text-[#5fd39a]"
            }
          >
            {message.text}
          </span>
        ) : null}
      </div>
    </form>
  )
}
