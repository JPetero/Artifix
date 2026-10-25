"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"

import { ActionButton } from "@/components/admin/action-button"
import { Badge, FIELD, PILL } from "@/components/admin/admin-ui"
import { Input } from "@/components/ui/input"
import type { DashboardMethod } from "@/lib/affiliates/reads"
import type { PayoutMethodId } from "@/lib/db/schemas"
import { linkPayoutMethod, removePayoutMethod } from "@/lib/payouts/actions"
import type { MethodOption } from "@/lib/payouts/registry"

/**
 * Linked payout methods and the forms to add one (decision 13.30). Only
 * methods whose provider is configured are offered. Stripe sends the
 * affiliate to its hosted onboarding; PayPal, Wise and GCash take a few
 * fields that go straight to the server.
 */

type Field = {
  name: string
  label: string
  placeholder?: string
  type?: string
  options?: readonly string[]
}

const FIELDS: Partial<Record<PayoutMethodId, Field[]>> = {
  paypal: [
    {
      name: "email",
      label: "PayPal email",
      type: "email",
      placeholder: "you@example.com",
    },
  ],
  wise: [
    { name: "email", label: "Recipient email", type: "email" },
    { name: "accountHolderName", label: "Full name on the bank account" },
    {
      name: "currency",
      label: "Currency",
      options: ["USD", "EUR", "GBP", "PHP", "AUD", "CAD", "SGD"],
    },
  ],
  gcash: [
    {
      name: "accountNumber",
      label: "GCash number",
      placeholder: "09XXXXXXXXX",
    },
    { name: "accountName", label: "Name registered on GCash" },
  ],
}

const STATUS: Record<DashboardMethod["status"], string> = {
  active: "Ready",
  pending_onboarding: "Setup unfinished",
  disabled: "Disabled",
}

function LinkForm({
  option,
  existing,
}: {
  option: MethodOption
  existing?: DashboardMethod
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (FIELDS[option.id] ?? []).map((field) => [
        field.name,
        field.options?.[0] ?? "",
      ])
    )
  )
  const [error, setError] = useState<string | null>(null)
  const fields = FIELDS[option.id] ?? []
  const submit = (event?: React.FormEvent) => {
    event?.preventDefault()
    start(async () => {
      setError(null)
      const result = await linkPayoutMethod({
        method: option.id,
        fields: values,
      }).catch(() => null)
      if (!result) return setError("Could not save. Try again.")
      if (!result.ok) return setError(result.error)
      if (result.data.redirectUrl) {
        window.location.assign(result.data.redirectUrl)
        return
      }
      router.refresh()
    })
  }
  const label =
    option.id === "stripe_connect"
      ? existing?.status === "active"
        ? "Manage card or bank on Stripe"
        : existing
          ? "Continue setup on Stripe"
          : "Connect with Stripe"
      : existing
        ? "Update"
        : "Add"
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-xl bg-white/[0.03] p-3"
    >
      <div className="flex flex-col gap-0.5">
        <p className="text-sm leading-5 font-semibold">{option.label}</p>
        <p className="text-[13px] leading-5 text-muted-foreground">
          {option.description}
        </p>
      </div>
      {fields.length > 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {fields.map((field) => (
            <label
              key={field.name}
              className="flex flex-col gap-1 text-[13px] leading-5 text-muted-foreground"
            >
              {field.label}
              {field.options ? (
                <select
                  className={FIELD}
                  value={values[field.name] ?? ""}
                  onChange={(event) =>
                    setValues({ ...values, [field.name]: event.target.value })
                  }
                >
                  {field.options.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  required
                  type={field.type ?? "text"}
                  autoComplete="off"
                  placeholder={field.placeholder}
                  value={values[field.name] ?? ""}
                  onChange={(event) =>
                    setValues({ ...values, [field.name]: event.target.value })
                  }
                />
              )}
            </label>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={PILL} disabled={pending}>
          {pending ? "Saving…" : label}
        </button>
        {error ? (
          <span role="alert" className="text-xs leading-4 text-[#ff8a8a]">
            {error}
          </span>
        ) : null}
      </div>
    </form>
  )
}

export function PayoutMethods({
  methods,
  options,
}: {
  methods: DashboardMethod[]
  options: MethodOption[]
}) {
  return (
    <div className="flex flex-col gap-3">
      {methods.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {methods.map((method) => (
            <li
              key={method.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] px-3 py-2"
            >
              <span className="flex flex-wrap items-center gap-2 text-sm leading-5">
                {method.label}
                <Badge tone={method.status === "active" ? "good" : "warn"}>
                  {STATUS[method.status]}
                </Badge>
                {!method.available ? (
                  <Badge tone="neutral">Not offered right now</Badge>
                ) : null}
              </span>
              <ActionButton
                action={() => removePayoutMethod({ id: method.id })}
                confirm="Remove this payout method?"
              >
                Remove
              </ActionButton>
            </li>
          ))}
        </ul>
      ) : null}
      {options.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {options.map((option) => (
            <LinkForm
              key={option.id}
              option={option}
              existing={methods.find((method) => method.method === option.id)}
            />
          ))}
        </div>
      ) : (
        <p className="text-sm leading-5 text-muted-foreground">
          No payout methods are available yet. We&apos;ll add them soon; your
          earnings stay in your balance meanwhile.
        </p>
      )}
    </div>
  )
}
