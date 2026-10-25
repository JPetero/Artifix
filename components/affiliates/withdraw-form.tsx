"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { FIELD, PRIMARY } from "@/components/admin/admin-ui"
import { Input } from "@/components/ui/input"
import { formatCents, parseUsdToCents } from "@/lib/affiliates/format"
import type { DashboardMethod } from "@/lib/affiliates/reads"
import { requestPayout } from "@/lib/payouts/actions"

/**
 * Withdraw (decision 13.30): an amount up to the available balance, at
 * least the minimum, to a ready payout method. An admin reviews each
 * request before it is paid.
 */
export function WithdrawForm({
  availableCents,
  minimumCents,
  methods,
  busy,
}: {
  availableCents: number
  minimumCents: number
  methods: DashboardMethod[]
  /** A withdrawal is already in progress. */
  busy: boolean
}) {
  const router = useRouter()
  const ready = methods.filter(
    (method) => method.status === "active" && method.available
  )
  const [pending, start] = useTransition()
  const [amount, setAmount] = useState(() =>
    availableCents >= minimumCents ? (availableCents / 100).toFixed(2) : ""
  )
  const [chosen, setChosen] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)

  if (busy)
    return (
      <p className="text-sm leading-5 text-muted-foreground">
        A withdrawal is in progress. You can request another once it is done.
      </p>
    )
  if (availableCents < minimumCents)
    return (
      <p className="text-sm leading-5 text-muted-foreground">
        You can withdraw once {formatCents(minimumCents)} is available.
      </p>
    )
  if (ready.length === 0)
    return (
      <p className="text-sm leading-5 text-muted-foreground">
        Add a payout method below to withdraw.
      </p>
    )

  // The first ready method until one is picked (methods can appear after mount).
  const methodId =
    ready.find((method) => method.id === chosen)?.id ?? ready[0]?.id ?? ""
  const cents = parseUsdToCents(amount)
  const valid =
    cents !== null &&
    cents >= minimumCents &&
    cents <= availableCents &&
    Boolean(methodId)

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid || cents === null) return
        start(async () => {
          setMessage(null)
          const result = await requestPayout({
            amountCents: cents,
            methodId,
          }).catch(() => null)
          if (!result) return setMessage({ tone: "error", text: "Try again." })
          if (!result.ok)
            return setMessage({ tone: "error", text: result.error })
          setMessage({
            tone: "ok",
            text: "Requested. We review withdrawals before sending them.",
          })
          router.refresh()
        })
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Amount (USD)
          <Input
            inputMode="decimal"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground">
          Send to
          <select
            className={FIELD}
            value={methodId}
            onChange={(event) => setChosen(event.target.value)}
          >
            {ready.map((method) => (
              <option key={method.id} value={method.id}>
                {method.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={PRIMARY} disabled={!valid || pending}>
          {pending ? "Requesting…" : "Withdraw"}
        </button>
        <span className="text-xs leading-4 text-muted-foreground">
          Minimum {formatCents(minimumCents)} · up to{" "}
          {formatCents(availableCents)}
        </span>
        {message ? (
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
        ) : null}
      </div>
    </form>
  )
}
